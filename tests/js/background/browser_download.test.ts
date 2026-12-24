import { describe, expect, it } from "vitest";
import { isBrowserDownloadableFormat } from "../../../src/background/browser_download.js";

describe("isBrowserDownloadableFormat", () => {
  it("rejects streaming manifests and webpage formats", () => {
    for (const format of ["M3U8", "MPD", "HLS", "DASH", "ISM", "SMOOTH", "PAGE", "YOUTUBE", "page", "youtube"]) {
      expect(isBrowserDownloadableFormat(format)).toBe(false);
    }
  });

  it("allows direct media formats", () => {
    for (const format of ["MP4", "WEBM", "MKV", "MP3", "M4A"]) {
      expect(isBrowserDownloadableFormat(format)).toBe(true);
    }
  });
});
