import { beforeEach, describe, expect, it, vi } from "vitest";
import { nativeRequestHeadersForVideo } from "../../../src/background/header_utils.js";
import { browserApi } from "../../../src/shared/browser_api.js";

describe("nativeRequestHeadersForVideo cookies", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps cookie headers larger than 4096 bytes up to 16384 bytes", async () => {
    const padding = "x".repeat(4500);
    vi.spyOn(browserApi.cookies, "getAll").mockResolvedValue([
      { name: "tracking", value: padding, path: "/" } as chrome.cookies.Cookie,
      { name: "vimeo", value: "session_token", path: "/" } as chrome.cookies.Cookie,
    ]);

    const headers = await nativeRequestHeadersForVideo(
      "https://vimeo.com/1234190827",
      "https://vimeo.com/1234190827",
    );
    const cookie = headers.find((h) => h.name === "Cookie")?.value || "";
    expect(cookie).toContain("vimeo=session_token");
    expect(cookie.length).toBeGreaterThan(4500);
  });

  it("merges parent-domain pageUrl cookies for subdomain video URLs", async () => {
    const getAllSpy = vi.spyOn(browserApi.cookies, "getAll").mockImplementation(async (details) => {
      if (details.url === "https://player.vimeo.com/video/1234190827") {
        return [{ name: "vuid", value: "123", path: "/" } as chrome.cookies.Cookie];
      }
      if (details.url === "https://vimeo.com/1234190827") {
        return [{ name: "vimeo", value: "auth_abc", path: "/" } as chrome.cookies.Cookie];
      }
      return [];
    });

    const headers = await nativeRequestHeadersForVideo(
      "https://player.vimeo.com/video/1234190827",
      "https://vimeo.com/1234190827",
    );
    expect(getAllSpy).toHaveBeenCalledTimes(2);
    const cookie = headers.find((h) => h.name === "Cookie")?.value || "";
    expect(cookie).toContain("vuid=123");
    expect(cookie).toContain("vimeo=auth_abc");
  });
});
