import os
import sys

NATIVE_HOST_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "src", "native_host"))
for root, _dirs, _files in os.walk(NATIVE_HOST_DIR):
    if root not in sys.path:
        sys.path.insert(0, root)

import media_resolver  # noqa: E402


def test_dynamic_loader_skips_static_manifest_and_dom_tokens():
    html = """
    <link rel="manifest" href="/manifest.webmanifest">
    <script>document.addEventListener('DOMContentLoaded', function() {});</script>
    """
    candidates = media_resolver.extract_media_candidates_from_text(
        html, "https://directdrama.com/series/claimed/episode-1"
    )
    assert candidates == []


def test_dynamic_loader_keeps_trailing_delimiter_loaders():
    script = """
    var base = "https://cdn.example.com/playlist?id=";
    var vid = "abc123def456";
    """
    candidates = media_resolver.extract_media_candidates_from_text(script, "https://example.com/watch")
    assert [c["url"] for c in candidates] == ["https://cdn.example.com/playlist?id=abc123def456"]


def test_escaped_rsc_m3u8_strips_trailing_backslash():
    rsc = r'self.__next_f.push([1,"{\"stream\":\"https://cdn.example.com/hls/master.m3u8\"}"])'
    candidates = media_resolver.extract_media_candidates_from_text(rsc, "https://example.com/watch")
    assert [c["url"] for c in candidates] == ["https://cdn.example.com/hls/master.m3u8"]


def test_open_url_does_not_impersonate_custom_urlopen():
    from urllib.error import HTTPError
    from urllib.request import Request

    def failing_urlopen(_req, timeout=5):
        raise HTTPError("https://example.com", 403, "Forbidden", {}, None)

    req = Request("https://example.com")
    try:
        media_resolver.open_url(req, timeout=5, urlopen_fn=failing_urlopen)
        assert False, "expected HTTPError"
    except HTTPError as exc:
        assert exc.code == 403


def test_drop_referrer_if_hotlinked_strips_referer_and_origin_when_bare_succeeds():
    from urllib.error import HTTPError

    class _Ok:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

    def fake_urlopen(req, timeout=8):
        hdrs = {k.lower(): v for k, v in req.header_items()}
        if "referer" in hdrs or "origin" in hdrs:
            raise HTTPError(req.full_url, 403, "Forbidden", {}, None)
        return _Ok()

    headers = [
        {"name": "Referer", "value": "https://directdrama.com/ep1"},
        {"name": "Origin", "value": "https://directdrama.com"},
        {"name": "Accept", "value": "*/*"},
    ]
    kept, referer = media_resolver.drop_referrer_if_hotlinked(
        "https://cdn.example.com/hls_1.m3u8?verify=abc",
        headers,
        "https://directdrama.com/ep1",
        urlopen_fn=fake_urlopen,
    )
    assert referer is None
    assert kept == [{"name": "Accept", "value": "*/*"}]


def test_drop_referrer_if_hotlinked_handles_extensionless_stream_and_origin_only_block():
    from urllib.error import HTTPError

    class _Ok:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

    def fake_urlopen(req, timeout=8):
        hdrs = {k.lower(): v for k, v in req.header_items()}
        if "origin" in hdrs or "referer" not in hdrs:
            raise HTTPError(req.full_url, 403, "Forbidden", {}, None)
        return _Ok()

    headers = [
        {"name": "Referer", "value": "https://site.example/ep1"},
        {"name": "Origin", "value": "https://site.example"},
    ]
    kept, referer = media_resolver.drop_referrer_if_hotlinked(
        "https://cdn.example.com/api/play?token=xyz",
        headers,
        "https://site.example/ep1",
        media_format="M3U8",
        urlopen_fn=fake_urlopen,
    )
    assert referer == "https://site.example/ep1"
    assert kept == [{"name": "Referer", "value": "https://site.example/ep1"}]


def test_drop_referrer_if_hotlinked_honors_cancel_event():
    import threading

    called = False

    def fake_urlopen(_req, timeout=3):
        nonlocal called
        called = True
        raise AssertionError("should not probe after cancel")

    cancel = threading.Event()
    cancel.set()
    headers = [{"name": "Referer", "value": "https://site.example/ep1"}]
    kept, referer = media_resolver.drop_referrer_if_hotlinked(
        "https://cdn.example.com/hls_1.m3u8",
        headers,
        "https://site.example/ep1",
        urlopen_fn=fake_urlopen,
        cancel_event=cancel,
    )
    assert not called
    assert kept == headers
    assert referer == "https://site.example/ep1"




