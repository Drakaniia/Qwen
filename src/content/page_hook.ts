import { extractStreamingUrlsFromText } from "../shared/streaming_patterns.js";

const HOOK_SOURCE = "qwin-page-hook";
const HOOK_INSTALLED = "__qwinPageHookInstalled";
const MAX_TEXT_SCAN_BYTES = 512_000;
const MEDIA_CT_RE = /(?:mpegurl|dash\+xml|^video\/|^audio\/)/i;
const TEXT_CT_RE = /(?:json|text\/|javascript)/i;
const SSE_CT_RE = /text\/event-stream/i;
const OCTET_CT_RE = /octet-stream/i;
const RELATIVE_MEDIA_RE = /["'](\/[^"'`<>\s]+?\.(?:m3u8|mpd|mp4|m4v|webm)(?:[?#][^"'`<>\s]*)?)["']/gi;

interface CapturedItem {
  url: string;
  contentType: string;
}

function shouldScanBody(contentType: string, contentLengthHeader: string | null): boolean {
  if (SSE_CT_RE.test(contentType)) return false;
  const contentLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
  if (Number.isFinite(contentLength) && contentLength > MAX_TEXT_SCAN_BYTES) return false;
  if (OCTET_CT_RE.test(contentType)) {
    return Number.isFinite(contentLength) && contentLength > 0 && contentLength <= MAX_TEXT_SCAN_BYTES;
  }
  return !contentType || TEXT_CT_RE.test(contentType);
}

async function readBoundedResponseText(response: Response): Promise<string> {
  const cloned = response.clone();
  const body = cloned.body;
  if (!body || typeof body.getReader !== "function") {
    return cloned.text();
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_TEXT_SCAN_BYTES) {
        await reader.cancel().catch(() => {});
        return "";
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } catch {
    return "";
  }
}

function emitCaptured(win: Window, items: CapturedItem[]) {
  if (!items.length) return;
  try {
    win.postMessage({ source: HOOK_SOURCE, urls: items }, "*");
  } catch {
    // Best-effort bridge to isolated content script.
  }
}

function inspectTextPayload(win: Window, url: string, text: string) {
  if (!text || text.length > MAX_TEXT_SCAN_BYTES) return;
  const trimmed = text.trimStart();
  if (trimmed.startsWith("#EXTM3U") || trimmed.startsWith("<MPD")) {
    emitCaptured(win, [
      { url, contentType: trimmed.startsWith("#EXTM3U") ? "application/vnd.apple.mpegurl" : "application/dash+xml" },
    ]);
    return;
  }
  const items: CapturedItem[] = extractStreamingUrlsFromText(text).map((item) => ({ url: item.url, contentType: "" }));
  for (const match of text.matchAll(RELATIVE_MEDIA_RE)) {
    try {
      const abs = new URL(match[1], url).href;
      if (!items.some((item) => item.url === abs)) {
        items.push({ url: abs, contentType: "" });
      }
    } catch {
      // Ignore invalid relative URLs.
    }
  }
  emitCaptured(win, items);
}

function inspectResponse(
  win: Window,
  url: string,
  contentType: string,
  contentLength: string | null,
  readText?: () => Promise<string> | string,
) {
  if (!url) return;
  if (MEDIA_CT_RE.test(contentType)) {
    emitCaptured(win, [{ url, contentType }]);
    return;
  }
  if (readText && shouldScanBody(contentType, contentLength)) {
    try {
      const result = readText();
      if (typeof result === "string") {
        inspectTextPayload(win, url, result);
      } else if (result && typeof result.then === "function") {
        result.then(
          (text) => inspectTextPayload(win, url, text),
          () => {},
        );
      }
    } catch {
      // Ignore unreadable bodies.
    }
  }
}

export function installPageHook(win: Window = window) {
  const target = win as unknown as Record<string, unknown>;
  if (target[HOOK_INSTALLED]) return;
  target[HOOK_INSTALLED] = true;

  if (typeof win.fetch === "function") {
    const origFetch = win.fetch.bind(win);
    win.fetch = function qwinFetch(...args: Parameters<typeof fetch>) {
      const [input] = args;
      const reqUrl = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
      const promise = origFetch(...args);
      promise.then(
        (response) => {
          try {
            const ct = response.headers.get("content-type") || "";
            const cl = response.headers.get("content-length");
            const finalUrl = response.url || reqUrl;
            inspectResponse(win, finalUrl, ct, cl, () => readBoundedResponseText(response));
          } catch {
            // Never interfere with page fetch.
          }
        },
        () => {},
      );
      return promise;
    };
  }

  const xhrCtor = (win as Window & typeof globalThis).XMLHttpRequest;
  if (typeof xhrCtor === "function") {
    const proto = xhrCtor.prototype;
    const origOpen = proto.open;
    const origSend = proto.send;
    const xhrUrls = new WeakMap<XMLHttpRequest, string>();

    proto.open = function qwinXhrOpen(method: string, url: string | URL, ...rest: unknown[]) {
      xhrUrls.set(this, String(url || ""));
      return (origOpen as (...args: unknown[]) => unknown).apply(this, [method, url, ...rest]);
    };

    proto.send = function qwinXhrSend(...args: Parameters<typeof origSend>) {
      this.addEventListener(
        "load",
        () => {
          try {
            const ct = this.getResponseHeader("content-type") || "";
            const cl = this.getResponseHeader("content-length");
            const finalUrl = this.responseURL || xhrUrls.get(this) || "";
            const canReadText = !this.responseType || this.responseType === "text";
            inspectResponse(win, finalUrl, ct, cl, canReadText ? () => this.responseText : undefined);
          } catch {
            // Never interfere with page XHR.
          }
        },
        { once: true },
      );
      return origSend.apply(this, args);
    };
  }
}

if (typeof window !== "undefined") {
  installPageHook(window);
}
