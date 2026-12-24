"""Offline per-user setup. Runs with the embedded Python in the extracted ZIP."""

import argparse
import base64
import hashlib
import json
import os
import secrets
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import winreg
from pathlib import Path

SOURCE = Path(__file__).resolve().parent
APP = Path(os.environ["LOCALAPPDATA"]) / "Qwin" / "app"
HOST = "com.qwin.video_downloader"
KEY = rf"Software\Yandex\YandexBrowser\NativeMessagingHosts\{HOST}"
EXTENSION_ID = "dbjddokdmkodnkiaccmbjagfalmmmkmi"
NATIVE = Path("src/native_host")
MANIFEST = NATIVE / f"{HOST}.yandex.json"
LAUNCHER = NATIVE / "qwin_video_host.bat"
TOOLS = ("ytDlp", "ffmpeg", "aria2c", "nM3u8DlRe", "streamlink")


def probe(root):
    """Exercise the actual batch launcher with a length-prefixed native message."""
    extension = root / "extension"
    manifest = json.loads((extension / "manifest.json").read_bytes())
    digest = hashlib.sha256(base64.b64decode(manifest["key"], validate=True)).hexdigest()
    if "".join(chr(97 + int(c, 16)) for c in digest[:32]) != EXTENSION_ID:
        raise ValueError("Extension ID does not match the Qwin helper.")
    files = [
        root / "python/python.exe",
        root / "tools/aria2/aria2c.exe",
        root / "tools/n_m3u8dl-re/N_m3u8DL-RE.exe",
        extension / manifest["background"]["service_worker"],
        extension / manifest["action"]["default_popup"],
        extension / manifest["options_ui"]["page"],
        *(extension / js for script in manifest["content_scripts"] for js in script["js"]),
    ]
    for file in files:
        if not file.is_file() or not file.stat().st_size:
            raise FileNotFoundError(f"Missing or empty file: {file}")
    request = b'{"type":"ping","id":"setup"}'
    # The executable name is constant. Passing cwd separately keeps shell metacharacters out of cmd.
    result = subprocess.run(
        [os.environ["COMSPEC"], "/d", "/c", r".\qwin_video_host.bat"],
        cwd=root / NATIVE,
        input=struct.pack("<I", len(request)) + request,
        stdout=subprocess.PIPE,
        check=True,
        timeout=25,
    )
    raw = result.stdout
    if len(raw) < 4 or int.from_bytes(raw[:4], "little") != len(raw) - 4:
        raise ValueError("Invalid native messaging response.")
    pong = json.loads(raw[4:])
    if (pong.get("type"), pong.get("id"), pong.get("version")) != ("pong", "setup", manifest["version"]):
        raise ValueError("Helper ping failed or the extension and helper versions differ.")
    missing = [tool for tool in TOOLS if pong["dependencies"].get(tool) is not True]
    if missing:
        raise ValueError(f"Missing helper tools: {', '.join(missing)}")
    return manifest["version"]


def registration():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, KEY) as key:
            return winreg.QueryValueEx(key, "")
    except FileNotFoundError:
        return None


def register(value):
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, KEY) as key:
        if value is None:
            if registration() is not None:
                winreg.DeleteValue(key, "")
        else:
            winreg.SetValueEx(key, "", 0, value[1], value[0])


def install():
    """Check the entire replacement before switching a working installation."""
    APP.parent.mkdir(parents=True, exist_ok=True)
    if APP.exists() and not (APP / ".qwin-install").is_file():
        raise RuntimeError(f"Refusing to replace an unrelated folder: {APP}")
    if SOURCE == APP or APP in SOURCE.parents:
        raise RuntimeError("Run install.bat from the extracted ZIP outside the installed app.")
    old = registration()
    backup = APP.parent / "app.previous"
    if backup.exists():
        raise RuntimeError(f"An earlier update needs recovery. Check {backup} before retrying.")
    with tempfile.TemporaryDirectory(dir=APP.parent, prefix="setup-", ignore_cleanup_errors=True) as temp:
        stage = Path(temp) / "new"
        for folder in ("extension", "python", "tools", NATIVE):
            ignore = shutil.ignore_patterns("__pycache__", "setup.pending", "setup.verified")
            shutil.copytree(SOURCE / folder, stage / folder, ignore=ignore)
        version = probe(stage)
        host = {
            "name": HOST,
            "description": "Qwin Video Downloader native host",
            "path": str(APP / LAUNCHER),
            "type": "stdio",
            "allowed_origins": [f"chrome-extension://{EXTENSION_ID}/"],
        }
        (stage / MANIFEST).write_text(json.dumps(host, indent=2), encoding="utf-8")
        (stage / ".qwin-install").write_text(version, encoding="ascii")
        if APP.exists():
            APP.rename(backup)
        try:
            stage.rename(APP)
            target = (str(APP / MANIFEST), winreg.REG_SZ)
            register(target)
            if registration() != target:
                raise RuntimeError("Yandex helper registration could not be verified.")
        except BaseException:
            if not stage.exists():
                APP.rename(stage)
            if backup.exists():
                backup.rename(APP)
            if registration() != old:
                register(old)
            raise
        if backup.exists():
            shutil.rmtree(backup, ignore_errors=True)
    print(f"Qwin {version} helper registered. All five tools passed the startup check.")


def find_yandex():
    for name in ("LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"):
        base = os.environ.get(name)
        if base:
            browser = Path(base) / "Yandex/YandexBrowser/Application/browser.exe"
            if browser.is_file():
                return browser
    return None


def verify(guide, timeout=120):
    if registration() != (str(APP / MANIFEST), winreg.REG_SZ) or not (APP / MANIFEST).is_file():
        raise RuntimeError("Missing Yandex registration. Run install.bat again.")
    pending = APP / NATIVE / "setup.pending"
    verified = APP / NATIVE / "setup.verified"
    token = secrets.token_hex(16)
    verified.unlink(missing_ok=True)
    pending.write_text(token, encoding="ascii")
    try:
        if guide:
            print("\nIn your usual Yandex profile, open browser://extensions.")
            print("1. Enable Developer mode. If Qwin already uses this folder, click Reload.")
            print("2. Otherwise choose Load unpacked (Upload unpacked extension). Select:")
            print(f"   {APP / 'extension'}")
            print("   Save settings and history before removing a conflicting old copy.")
            browser = find_yandex()
            if browser:
                subprocess.Popen([browser, "chrome://extensions/"])
            else:
                print("Yandex was not found in standard locations. Open it manually.")
            explorer = Path(os.environ["SystemRoot"]) / "explorer.exe"
            subprocess.Popen([str(explorer), "/select," + str(APP / "extension")])
        print("Open Qwin in Yandex. Waiting up to two minutes for the extension to confirm the helper ping...")
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if verified.is_file() and verified.read_text(encoding="ascii") == token:
                print("Verified: Qwin in Yandex received a reply from the installed helper.")
                return 0
            time.sleep(0.5)
        print("Yandex connection unconfirmed. Check the extension and run verify.bat to retry.")
        return 2
    finally:
        pending.unlink(missing_ok=True)
        verified.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--helper-only", action="store_true")
    modes.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    if args.verify:
        probe(APP)
        return verify(False)
    print("Installing Qwin under", APP)
    install()
    if args.helper_only:
        print("Helper only. Yandex was left untouched. Extension connection unverified.")
        return 0
    return verify(True)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, RuntimeError, subprocess.SubprocessError) as error:
        print(f"Qwin setup failed: {error}", file=sys.stderr)
        sys.exit(1)
