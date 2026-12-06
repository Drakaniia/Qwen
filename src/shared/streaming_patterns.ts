/**
 * Pull candidate media URLs out of page text (inline scripts, JSON-LD, player configs).
 *
 * There are no host or CDN lists in this file, on purpose. It used to hold ~50
 * hardcoded streaming-host shapes, a URL-pattern classifier and a CORS host list. Each
 * one had the same failure: a site nobody had added looked "not downloadable". Detection
 * now trusts the server instead (`background/background_webrequest.ts`: the response's
 * Content-Type, the browser's `media` stamp, octet-stream over 206) and, when all else
 * fails, the byte probe (`background/media_probe.ts`).
 *
 * What is left matches URL *structure* only (a media extension, a segment extension, a
 * `file:`/`src:` config key, a signed-URL query). Every hit still goes through
 * `page_detection.ts:addCandidate`, which decides whether it is a video.
 */

/** One scanner in {@link extractStreamingUrlsFromText}, in scan order. */
interface TextExtractionRule {
  /** Reported on every hit — how the URL was recognized. */
  readonly confidence: string;
  readonly pattern: RegExp;
  /** Capture group holding the URL; defaults to the whole match. */
  readonly group?: number;
  /** Extra gate — the config-object scanner only keeps media-looking URLs. */
  readonly accept?: (url: string) => boolean;
  /**
   * Skip a URL an earlier scanner already reported. Defaults to true; the first
   * scanner opts out, because its loop pushed every match unconditionally in the
   * code this table replaced and a caller may be counting occurrences.
   */
  readonly dedupe?: boolean;
}

const MEDIA_EXTENSION_RE = /\.(?:mp4|m4v|webm|m3u8|mpd|flv|avi|mov|mkv|ts)/i;

/**
 * The scanners run over inline scripts and configs.
 *
 * Order is the contract: the extension scanner runs first so its hits claim the
 * `extension` label, and the later scanners only add what is not already found.
 */
const TEXT_EXTRACTION_RULES: readonly TextExtractionRule[] = [
  {
    confidence: "extension",
    // Standard media URLs with video extensions
    pattern: /(?:(?:https?:)?\/\/)[^"'`<>\s)]+?(?:\.(?:mp4|m4v|webm|m3u8|mpd|flv|avi|mov|mkv)(?:[?#][^"'`<>\s)]*)?)/gi,
    dedupe: false,
  },
  {
    confidence: "manifest",
    // Manifest and segment extensions
    pattern: /(?:(?:https?:)?\/\/)[^"'`<>\s)]+?(?:\.(?:m3u8|mpd|ts|m4s)(?:[?#][^"'`<>\s)]*)?)/gi,
  },
  {
    confidence: "config",
    // Player config objects with 'file', 'src', 'url' containing video URLs
    pattern: /(?:file|src|url|video|source)\s*[:=]\s*["']((?:https?:)?\/\/[^"']+?)["']/gi,
    group: 1,
    accept: (url) => MEDIA_EXTENSION_RE.test(url),
  },
  {
    confidence: "signed",
    // URLs with signed/token parameters (indicates CDN delivery)
    pattern:
      /((?:https?:)?\/\/[^"'`<>\s)]+?(?:expires?|e|exp|se|st|token|signature|sig|Policy|Key-Pair-Id)[^"'`<>\s)]*)/gi,
    group: 1,
  },
];

/** One URL the text scanner pulled out, and how it was recognized. */
export interface ExtractedStreamingUrl {
  url: string;
  confidence: string;
}

/**
 * Extract potential video URLs from text content (scripts, configs, responses):
 * player config objects, JSON payloads and variable assignments.
 */
export function extractStreamingUrlsFromText(text: string): ExtractedStreamingUrl[] {
  const results: ExtractedStreamingUrl[] = [];
  if (!text || typeof text !== "string") return results;

  for (const rule of TEXT_EXTRACTION_RULES) {
    for (const match of text.matchAll(rule.pattern)) {
      const url = rule.group ? match[rule.group] : match[0];
      const accepted = !rule.accept || rule.accept(url);
      const seen = rule.dedupe === false ? false : results.some((found) => found.url === url);
      if (accepted && !seen) {
        results.push({ url, confidence: rule.confidence });
      }
    }
  }

  return results;
}
