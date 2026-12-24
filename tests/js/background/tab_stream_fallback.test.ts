import { describe, expect, it } from "vitest";
import { rankTabStreamCandidates } from "../../../src/background/download_fallbacks.js";
import type { VideoRecord } from "../../../src/background/types.js";

const variants = (video: VideoRecord) => video.variants || [video];

describe("rankTabStreamCandidates", () => {
  it("prefers same frameUrl over other frames and prefers M3U8/MPD over direct files", () => {
    const target: VideoRecord = {
      id: "blob-1",
      url: "blob:https://player.a/123",
      pageUrl: "https://site.example/watch",
      frameUrl: "https://player.a/embed/1",
      downloadable: false,
    };
    const videos: VideoRecord[] = [
      target,
      {
        id: "other-frame",
        url: "https://cdn.example/other.m3u8",
        format: "M3U8",
        pageUrl: "https://site.example/watch",
        frameUrl: "https://player.b/embed/2",
        downloadable: true,
      },
      {
        id: "same-frame-mp4",
        url: "https://cdn.example/video.mp4",
        format: "MP4",
        pageUrl: "https://site.example/watch",
        frameUrl: "https://player.a/embed/1",
        downloadable: true,
      },
      {
        id: "same-frame-hls",
        url: "https://cdn.example/master.m3u8",
        format: "M3U8",
        pageUrl: "https://site.example/watch",
        frameUrl: "https://player.a/embed/1",
        downloadable: true,
      },
    ];

    const ranked = rankTabStreamCandidates(videos, target, variants);
    expect(ranked.map((v) => v.id)).toEqual(["same-frame-hls", "same-frame-mp4"]);
  });

  it("matches unframed network streams on the same pageUrl", () => {
    const target: VideoRecord = {
      id: "blob-1",
      url: "blob:https://site.example/123",
      pageUrl: "https://site.example/watch",
      frameUrl: "https://site.example/watch",
      downloadable: false,
    };
    const stream: VideoRecord = {
      id: "net-hls",
      url: "https://cdn.example/master.m3u8",
      format: "M3U8",
      pageUrl: "https://site.example/watch",
      downloadable: true,
    };

    expect(rankTabStreamCandidates([target, stream], target, variants).map((v) => v.id)).toEqual(["net-hls"]);
  });

  it("refuses to guess when multiple distinct streams exist in other frames", () => {
    const target: VideoRecord = {
      id: "blob-1",
      url: "blob:https://player.a/123",
      pageUrl: "https://site.example/feed",
      frameUrl: "https://player.a/embed/1",
      downloadable: false,
    };
    const videos: VideoRecord[] = [
      target,
      {
        id: "vid-b",
        url: "https://cdn.example/b.m3u8",
        format: "M3U8",
        pageUrl: "https://site.example/feed",
        frameUrl: "https://player.b/embed/2",
        downloadable: true,
      },
      {
        id: "vid-c",
        url: "https://cdn.example/c.m3u8",
        format: "M3U8",
        pageUrl: "https://site.example/feed",
        frameUrl: "https://player.c/embed/3",
        downloadable: true,
      },
    ];

    expect(rankTabStreamCandidates(videos, target, variants)).toEqual([]);
  });

  it("allows fallback to a single unique video in another frame (even with multiple variants)", () => {
    const target: VideoRecord = {
      id: "blob-1",
      url: "blob:https://player.a/123",
      pageUrl: "https://site.example/watch",
      frameUrl: "https://player.a/embed/1",
      downloadable: false,
    };
    const singleVideo: VideoRecord = {
      id: "nested-video",
      url: "https://cdn.example/720.mp4",
      format: "MP4",
      pageUrl: "https://site.example/watch",
      frameUrl: "https://nested.player/iframe",
      downloadable: true,
      variants: [
        {
          id: "nested-mp4",
          url: "https://cdn.example/720.mp4",
          format: "MP4",
          pageUrl: "https://site.example/watch",
          frameUrl: "https://nested.player/iframe",
          downloadable: true,
        },
        {
          id: "nested-hls",
          url: "https://cdn.example/master.m3u8",
          format: "M3U8",
          pageUrl: "https://site.example/watch",
          frameUrl: "https://nested.player/iframe",
          downloadable: true,
        },
      ],
    };

    expect(rankTabStreamCandidates([target, singleVideo], target, variants).map((v) => v.id)).toEqual([
      "nested-hls",
      "nested-mp4",
    ]);
  });
});
