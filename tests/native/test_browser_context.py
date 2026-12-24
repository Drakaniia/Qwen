from pathlib import Path

from browser_context import remove_temp_files, write_cookie_file_from_headers


def test_write_cookie_file_broadens_vimeo_subdomain(tmp_path):
    cookie_path = write_cookie_file_from_headers(
        "https://player.vimeo.com/video/1234190827",
        [{"name": "Cookie", "value": "vimeo=secret_token; vuid=123"}],
        temp_dir=str(tmp_path),
    )
    assert cookie_path is not None
    try:
        lines = Path(cookie_path).read_text(encoding="utf-8").splitlines()
        assert ".vimeo.com\tTRUE\t/\tTRUE\t0\tvimeo\tsecret_token" in lines
        assert ".vimeo.com\tTRUE\t/\tTRUE\t0\tvuid\t123" in lines
    finally:
        remove_temp_files([cookie_path])


def test_write_cookie_file_broadens_www_prefix(tmp_path):
    cookie_path = write_cookie_file_from_headers(
        "https://www.example.com/watch",
        [{"name": "Cookie", "value": "sid=abc"}],
        temp_dir=str(tmp_path),
    )
    assert cookie_path is not None
    try:
        lines = Path(cookie_path).read_text(encoding="utf-8").splitlines()
        assert ".example.com\tTRUE\t/\tTRUE\t0\tsid\tabc" in lines
    finally:
        remove_temp_files([cookie_path])


def test_write_cookie_file_broadens_other_subdomains_and_guards_cc_sld(tmp_path):
    music_path = write_cookie_file_from_headers(
        "https://music.youtube.com/playlist?list=LM",
        [{"name": "Cookie", "value": "SAPISID=tok"}],
        temp_dir=str(tmp_path),
    )
    uk_apex_path = write_cookie_file_from_headers(
        "https://bbc.co.uk/iplayer/episode/1",
        [{"name": "Cookie", "value": "ck=1"}],
        temp_dir=str(tmp_path),
    )
    uk_sub_path = write_cookie_file_from_headers(
        "https://www.bbc.co.uk/iplayer/episode/1",
        [{"name": "Cookie", "value": "ck=2"}],
        temp_dir=str(tmp_path),
    )
    assert music_path and uk_apex_path and uk_sub_path
    try:
        assert ".youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\ttok" in Path(music_path).read_text(encoding="utf-8").splitlines()
        assert "bbc.co.uk\tFALSE\t/\tTRUE\t0\tck\t1" in Path(uk_apex_path).read_text(encoding="utf-8").splitlines()
        assert ".bbc.co.uk\tTRUE\t/\tTRUE\t0\tck\t2" in Path(uk_sub_path).read_text(encoding="utf-8").splitlines()
    finally:
        remove_temp_files([music_path, uk_apex_path, uk_sub_path])
