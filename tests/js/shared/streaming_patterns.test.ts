import { describe, expect, it } from "vitest";

import { extractStreamingUrlsFromText } from "../../../src/shared/streaming_patterns.js";

/**
 * Some cases below pin what the scanner does with *missing* text (`null`). The
 * signature says `string`; the cast keeps the fixture as written instead of widening
 * the production signature to admit nonsense.
 */
const url = (value: unknown) => value as string;

describe("extractStreamingUrlsFromText", () => {
  it.each([
    ["", []],
    [null, []],
    ["no urls at all", []],
  ])("extractStreamingUrlsFromText(%j) === []", (text, expected) => {
    expect(extractStreamingUrlsFromText(url(text))).toEqual(expected);
  });

  it("finds extension urls", () => {
    const found = extractStreamingUrlsFromText('var src = "https://cdn.example/a.mp4";');
    expect(found).toEqual([{ url: "https://cdn.example/a.mp4", confidence: "extension" }]);
  });

  it("labels a fragment-free manifest url as a manifest only once", () => {
    const found = extractStreamingUrlsFromText('"https://cdn.example/a.m3u8"');
    expect(found).toEqual([{ url: "https://cdn.example/a.m3u8", confidence: "extension" }]);
  });

  it("labels a segment url as a manifest", () => {
    const found = extractStreamingUrlsFromText('"https://cdn.example/a.m4s"');
    expect(found).toEqual([{ url: "https://cdn.example/a.m4s", confidence: "manifest" }]);
  });

  it("picks a url out of a player config object", () => {
    const found = extractStreamingUrlsFromText('{ file: "https://cdn.example/stream.m3u8" }');
    expect(found).toEqual([{ url: "https://cdn.example/stream.m3u8", confidence: "extension" }]);
  });

  it("labels a signed url as signed", () => {
    const found = extractStreamingUrlsFromText('"https://assets.example/asset?signature=xyz"');
    expect(found).toEqual([{ url: "https://assets.example/asset?signature=xyz", confidence: "signed" }]);
  });

  it("deduplicates across patterns, keeping the first confidence seen", () => {
    const found = extractStreamingUrlsFromText('file: "https://cdn.example/a.mp4?token=1"');
    expect(found).toHaveLength(1);
    expect(found[0].confidence).toBe("extension");
  });
});
