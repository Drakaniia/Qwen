import { describe, expect, it, vi } from "vitest";
import { installPageHook } from "../../../src/content/page_hook.js";

describe("page_hook", () => {
  it("captures m3u8 URLs from JSON fetch responses without altering the response", async () => {
    const posted: unknown[] = [];
    const fakeWindow = {
      postMessage: (msg: unknown) => posted.push(msg),
      fetch: vi.fn(async () => ({
        url: "https://example.com/api/episode",
        headers: new Headers({ "content-type": "application/json" }),
        clone() {
          return {
            text: async () => JSON.stringify({ stream: "https://cdn.example.com/video/master.m3u8?token=abc" }),
          };
        },
      })),
    } as unknown as Window;

    installPageHook(fakeWindow);
    const res = await fakeWindow.fetch("https://example.com/api/episode");
    expect(res.url).toBe("https://example.com/api/episode");
    await new Promise((r) => setTimeout(r, 0));

    expect(posted).toEqual([
      {
        source: "qwin-page-hook",
        urls: [{ url: "https://cdn.example.com/video/master.m3u8?token=abc", contentType: "" }],
      },
    ]);
  });

  it("captures direct HLS responses by content-type", async () => {
    const posted: unknown[] = [];
    const fakeWindow = {
      postMessage: (msg: unknown) => posted.push(msg),
      fetch: vi.fn(async () => ({
        url: "https://cdn.example.com/stream/playlist",
        headers: new Headers({ "content-type": "application/vnd.apple.mpegurl" }),
        clone() {
          return { text: async () => "#EXTM3U" };
        },
      })),
    } as unknown as Window;

    installPageHook(fakeWindow);
    await fakeWindow.fetch("https://cdn.example.com/stream/playlist");
    await new Promise((r) => setTimeout(r, 0));

    expect(posted).toEqual([
      {
        source: "qwin-page-hook",
        urls: [{ url: "https://cdn.example.com/stream/playlist", contentType: "application/vnd.apple.mpegurl" }],
      },
    ]);
  });

  it("captures #EXTM3U manifest served as text/plain without .m3u8 extension", async () => {
    const posted: unknown[] = [];
    const fakeWindow = {
      postMessage: (msg: unknown) => posted.push(msg),
      fetch: vi.fn(async () => ({
        url: "https://cdn.example.com/api/stream/123?token=xyz",
        headers: new Headers({ "content-type": "text/plain" }),
        clone() {
          return { text: async () => "#EXTM3U\n#EXT-X-VERSION:3\n" };
        },
      })),
    } as unknown as Window;

    installPageHook(fakeWindow);
    await fakeWindow.fetch("https://cdn.example.com/api/stream/123?token=xyz");
    await new Promise((r) => setTimeout(r, 0));

    expect(posted).toEqual([
      {
        source: "qwin-page-hook",
        urls: [
          {
            url: "https://cdn.example.com/api/stream/123?token=xyz",
            contentType: "application/vnd.apple.mpegurl",
          },
        ],
      },
    ]);
  });

  it("resolves relative media URLs inside JSON responses", async () => {
    const posted: unknown[] = [];
    const fakeWindow = {
      postMessage: (msg: unknown) => posted.push(msg),
      fetch: vi.fn(async () => ({
        url: "https://site.example/api/stream/10",
        headers: new Headers({ "content-type": "application/json" }),
        clone() {
          return { text: async () => JSON.stringify({ url: "/px/pl/10/playlist.m3u8" }) };
        },
      })),
    } as unknown as Window;

    installPageHook(fakeWindow);
    await fakeWindow.fetch("https://site.example/api/stream/10");
    await new Promise((r) => setTimeout(r, 0));

    expect(posted).toEqual([
      {
        source: "qwin-page-hook",
        urls: [{ url: "https://site.example/px/pl/10/playlist.m3u8", contentType: "" }],
      },
    ]);
  });

  it("skips text/event-stream and unsized octet-stream without cloning the response", async () => {
    const posted: unknown[] = [];
    const cloneSpy = vi.fn(() => ({ text: async () => "#EXTM3U" }));
    const fakeWindow = {
      postMessage: (msg: unknown) => posted.push(msg),
      fetch: vi
        .fn()
        .mockResolvedValueOnce({
          url: "https://site.example/events",
          headers: new Headers({ "content-type": "text/event-stream" }),
          clone: cloneSpy,
        })
        .mockResolvedValueOnce({
          url: "https://site.example/big.bin",
          headers: new Headers({ "content-type": "application/octet-stream" }),
          clone: cloneSpy,
        })
        .mockResolvedValueOnce({
          url: "https://site.example/huge.json",
          headers: new Headers({ "content-type": "application/json", "content-length": "900000" }),
          clone: cloneSpy,
        }),
    } as unknown as Window;

    installPageHook(fakeWindow);
    await fakeWindow.fetch("https://site.example/events");
    await fakeWindow.fetch("https://site.example/big.bin");
    await fakeWindow.fetch("https://site.example/huge.json");
    await new Promise((r) => setTimeout(r, 0));

    expect(cloneSpy).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
  });

  it("cancels streamed fetch clones that exceed 512 KB", async () => {
    const posted: unknown[] = [];
    const cancelSpy = vi.fn(async () => {});
    const bigChunk = new Uint8Array(300_000).fill(65);
    let reads = 0;
    const fakeWindow = {
      postMessage: (msg: unknown) => posted.push(msg),
      fetch: vi.fn(async () => ({
        url: "https://site.example/api/big",
        headers: new Headers({ "content-type": "application/json" }),
        clone() {
          return {
            body: {
              getReader() {
                return {
                  read: async () => (reads++ < 2 ? { done: false, value: bigChunk } : { done: true, value: undefined }),
                  cancel: cancelSpy,
                };
              },
            },
          };
        },
      })),
    } as unknown as Window;

    installPageHook(fakeWindow);
    await fakeWindow.fetch("https://site.example/api/big");
    await new Promise((r) => setTimeout(r, 0));

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(posted).toEqual([]);
  });

  it("captures streams from XMLHttpRequest responses", () => {
    const posted: unknown[] = [];
    class FakeXHR {
      responseURL = "";
      responseType = "";
      responseText = "";
      headers = new Map<string, string>();
      listeners = new Map<string, () => void>();
      open(_method: string, url: string) {
        this.responseURL = url;
      }
      send() {
        this.listeners.get("load")?.();
      }
      addEventListener(event: string, fn: () => void) {
        this.listeners.set(event, fn);
      }
      getResponseHeader(name: string) {
        return this.headers.get(name.toLowerCase()) ?? null;
      }
    }

    const fakeWindow = {
      postMessage: (msg: unknown) => posted.push(msg),
      XMLHttpRequest: FakeXHR,
    } as unknown as Window;

    installPageHook(fakeWindow);
    const xhr = new FakeXHR();
    xhr.headers.set("content-type", "application/json");
    xhr.responseText = JSON.stringify({ src: "https://cdn.example.com/hls/index.m3u8" });
    xhr.open("GET", "https://site.example/api/xhr");
    xhr.send();

    expect(posted).toEqual([
      {
        source: "qwin-page-hook",
        urls: [{ url: "https://cdn.example.com/hls/index.m3u8", contentType: "" }],
      },
    ]);
  });
});
