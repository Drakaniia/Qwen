import { browserApi } from "../shared/browser_api.js";
import * as headerUtils from "./header_utils.js";
import { hasMediaContentType } from "../shared/media_protocols.js";
import type { TabId, VideoInput } from "./types.js";

/**
 * The two headers that mean "the server is handing me opaque binary bytes".
 *
 * `application/octet-stream` is what a CDN, a PHP proxy or an object store returns for
 * a file whose type it cannot or will not name — the most common shape for a real
 * stream URL with no extension. `hasMediaContentType` (`shared/media_protocols.ts`)
 * deliberately does not match it, so the broad listener pairs it with partial content
 * instead of accepting it on its own.
 */
const OPAQUE_BINARY_RE = /^(?:application|binary)\/octet-stream$/i;

/**
 * Pattern to detect Service Worker script URLs used as request initiators.
 */
const SERVICE_WORKER_SCOPE_RE =
  /(?:^|[/?#._-])(?:sw(?:\.js|\b)|serviceworker(?:\.js|\b)|service-worker(?:\.js|\b)|worker\.js)(?:$|[?#])/i;

/**
 * Check if a URL corresponds to a Service Worker script scope.
 */
function isServiceWorkerScopeUrl(url: unknown): boolean {
  if (!url || typeof url !== "string") {
    return false;
  }
  return SERVICE_WORKER_SCOPE_RE.test(url);
}

/**
 * Narrow URL patterns to avoid using "<all_urls>" for webRequest listeners.
 *
 * Covers common video file extensions and CDN URL patterns.
 */
const VIDEO_REQUEST_PATTERNS = [
  "*://*/*.mp4*",
  "*://*/*.m3u8*",
  "*://*/*.ts*",
  "*://*/*.webm*",
  "*://*/*.mkv*",
  "*://*/*.avi*",
  "*://*/*.mov*",
  "*://*/*.flv*",
  "*://*/*.wmv*",
  "*://*/*.m4s*",
  "*://*/*.mpd*",
  "*://*/*.key*",
  "*://*/*videoplayback*",
  "*://*/*dash*",
  "*://*/*hls*",
  "*://*/*segment*",
  "*://*/*media*",
  "*://*/*stream*",
  "*://*/*cdn*",
];

/**
 * The page URL a request was made from.
 *
 * `WebRequestDetails.documentUrl` was replaced by `documentId` in Chrome 106 and the
 * project floors at 148, so the declared details type no longer carries it — but the
 * request object's field is still what the page-scoped bookkeeping wants, so it is
 * read through a cast with `initiator` (which survives in the type) as the fallback.
 * This is the only place the two are mixed.
 */
function pageUrlFor(details: { documentUrl?: string; initiator?: string }): string {
  return details.documentUrl || details.initiator || "";
}

/** What `background.ts` injects so this module owns no detection logic itself. */
export interface WebRequestDeps {
  clearTab(tabId: TabId): void;
  addDetectedVideo(tabId: TabId, input: VideoInput, notify?: boolean): Promise<unknown>;
  detectFormat(url: string, contentType?: string): string;
  isLikelyVideoRequest(url: string, resourceType: string, contentType?: string): boolean;
  isBlockedMediaUrl(url: string, contentType?: string): boolean;
  VIDEO_EXTENSION_RE: RegExp;
  HLS_RE: RegExp;
  CDN_HINT_RE: RegExp;
  contentTypeFromHeaders(headers?: chrome.webRequest.HttpHeader[]): string;
  contentLengthFromHeaders(headers?: chrome.webRequest.HttpHeader[]): number | null;
}

/**
 * Initialize web request handlers with dependencies from background.ts.
 */
export function initWebRequestHandlers(deps: WebRequestDeps): void {
  const {
    clearTab,
    addDetectedVideo,
    detectFormat,
    isLikelyVideoRequest,
    isBlockedMediaUrl,
    VIDEO_EXTENSION_RE,
    HLS_RE,
    CDN_HINT_RE,
    contentTypeFromHeaders,
    contentLengthFromHeaders,
  } = deps;

  function handleBeforeRequest(details: chrome.webRequest.OnBeforeRequestDetails): void {
    if (!details || details.tabId < 0 || !details.url) {
      return;
    }

    if (details.type === "main_frame") {
      clearTab(details.tabId);
      return;
    }

    if (!isLikelyVideoRequest(details.url, details.type)) {
      return;
    }
    if (!VIDEO_EXTENSION_RE.test(details.url)) {
      return;
    }

    void addDetectedVideo(details.tabId, {
      url: details.url,
      format: detectFormat(details.url),
      source: HLS_RE.test(details.url) ? "hls-network" : "network",
      pageUrl: pageUrlFor(details),
    });
  }

  function handleBeforeSendHeaders(details: chrome.webRequest.OnBeforeSendHeadersDetails): void {
    if (!details || details.tabId < 0 || !details.url) {
      return;
    }
    if (details.type !== "media" && !VIDEO_EXTENSION_RE.test(details.url) && !CDN_HINT_RE.test(details.url)) {
      return;
    }
    headerUtils.rememberRequestHeaders(details);
  }

  function handleHeadersReceived(details: chrome.webRequest.OnHeadersReceivedDetails): void {
    if (!details || details.tabId < 0 || !details.url) {
      return;
    }

    const contentType = contentTypeFromHeaders(details.responseHeaders);
    if (!isLikelyVideoRequest(details.url, details.type, contentType)) {
      return;
    }

    const initiator = pageUrlFor(details);
    const source = isServiceWorkerScopeUrl(initiator) ? "service-worker" : contentType ? "headers" : "network";

    void addDetectedVideo(details.tabId, {
      url: details.url,
      format: detectFormat(details.url, contentType),
      source,
      pageUrl: pageUrlFor(details),
      contentType,
      sizeBytes: contentLengthFromHeaders(details.responseHeaders),
    });
  }

  /**
   * Broad onHeadersReceived listener — checks ALL responses (not just
   * VIDEO_REQUEST_PATTERNS) for media-related Content-Type headers.
   *
   * This is Coc Coc's key innovation: many CDNs serve video through URLs
   * without standard file extensions (.mp4, .m3u8). The only reliable way
   * to detect them is by checking Content-Type headers on every response.
   *
   * Previously, Qwin only checked responses matching narrow extension
   * patterns (VIDEO_REQUEST_PATTERNS). This missed videos served from
   * generic-looking CDN URLs.
   */
  function handleHeadersReceivedBroad(details: chrome.webRequest.OnHeadersReceivedDetails): void {
    if (!details || details.tabId < 0 || !details.url) {
      return;
    }

    const contentType = contentTypeFromHeaders(details.responseHeaders);
    // Block list runs first on every path (e.g. /cdn-cgi/ infra, .js, non-media types).
    if (isBlockedMediaUrl(details.url, contentType)) {
      return;
    }

    // Skip if already handled by the narrow handler (avoid duplicates)
    if (VIDEO_EXTENSION_RE.test(details.url) || CDN_HINT_RE.test(details.url)) {
      return;
    }

    // ── Three independent ways in, none of them a precondition for another ──
    //
    // All three are facts the server or the browser stated about this response. There
    // is no host or URL-pattern list: one used to be a *required* second key on top of
    // the Content-Type, then a fourth way in, and either way a site nobody had added
    // looked "not downloadable". A response that none of these name falls through to
    // the byte probe (`background/media_probe.ts`) if everything else fails.
    //
    // 1. The server named a media type. Server truth is sufficient on its own.
    // 2. The browser stamped the request `media` — Chrome only does that for a request a
    //    media element started, whatever Content-Type the server chose.
    // 3. Opaque bytes over a ranged response: `application/octet-stream` + HTTP 206, the
    //    shape of a progressive file behind a proxy or a signed object-store URL. Both
    //    halves are required because either alone is how ordinary chunked traffic looks.
    const mediaType = hasMediaContentType(contentType);
    const mediaRequest = details.type === "media";
    const opaqueRange =
      OPAQUE_BINARY_RE.test(contentType.split(";", 1)[0].trim()) && Number(details.statusCode) === 206;

    if (!mediaType && !mediaRequest && !opaqueRange) {
      return;
    }

    void addDetectedVideo(details.tabId, {
      url: details.url,
      format: detectFormat(details.url, contentType),
      source: mediaRequest && !mediaType ? "media-request" : "headers-broad",
      pageUrl: pageUrlFor(details),
      contentType,
      sizeBytes: contentLengthFromHeaders(details.responseHeaders),
    });
  }

  // Tab clearing on main_frame navigation — still needs <all_urls>
  browserApi.webRequest.onBeforeRequest.addListener(handleBeforeRequest, {
    urls: ["<all_urls>"],
    types: ["main_frame"],
  });

  // Video detection — narrow patterns only
  browserApi.webRequest.onBeforeRequest.addListener(handleBeforeRequest, {
    urls: VIDEO_REQUEST_PATTERNS,
  });

  // Request headers for video download context — narrow patterns + extraHeaders
  browserApi.webRequest.onBeforeSendHeaders.addListener(handleBeforeSendHeaders, { urls: VIDEO_REQUEST_PATTERNS }, [
    "requestHeaders",
    "extraHeaders",
  ]);

  // Response headers for video detection — narrow patterns only
  browserApi.webRequest.onHeadersReceived.addListener(handleHeadersReceived, { urls: VIDEO_REQUEST_PATTERNS }, [
    "responseHeaders",
  ]);

  // ── Coc Coc-style broad scanning ──────────────────────────────────────
  //
  // This listener checks ALL responses (not just VIDEO_REQUEST_PATTERNS) for what the
  // server says they are. This catches videos served from URLs with no standard file
  // extension (.mp4, .m3u8). There is deliberately no URL-pattern-only listener: a URL
  // string says nothing a response header does not say better.

  // Broad onHeadersReceived: check ALL responses for media Content-Type
  browserApi.webRequest.onHeadersReceived.addListener(handleHeadersReceivedBroad, { urls: ["<all_urls>"] }, [
    "responseHeaders",
  ]);
}

export { VIDEO_REQUEST_PATTERNS };
