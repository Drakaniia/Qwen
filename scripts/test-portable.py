"""Release smoke test. Exercise the shipped ZIP with an isolated install and HKCU key."""

import importlib.util
import json
import os
import struct
import subprocess
import sys
import tempfile
import uuid
import winreg
import zipfile
from pathlib import Path


def check_bundle(root):
    spec = importlib.util.spec_from_file_location("portable", root / "install.py")
    installer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(installer)
    installer.APP = root.parent / "test install" / "Qwin" / "app"
    installer.KEY = rf"Software\QwinReleaseTest-{uuid.uuid4().hex}"
    app = installer.APP
    assert not (root / "extension/native-host").exists()
    assert not (root / "extension/src/native_host").exists()
    # A failed verification from the actual batch wrapper must reach cmd's caller.
    failed = subprocess.run(
        [os.environ["COMSPEC"], "/d", "/c", r".\install.bat", "--verify"],
        cwd=root,
        env=dict(os.environ, LOCALAPPDATA=str(root.parent / "empty")),
        capture_output=True,
        timeout=30,
    )
    assert failed.returncode == 1 and b"Qwin setup failed" in failed.stderr, failed
    try:
        installer.install()
        manifest = json.loads((app / installer.MANIFEST).read_bytes())
        assert manifest["allowed_origins"] == [f"chrome-extension://{installer.EXTENSION_ID}/"]
        assert manifest["path"] == str(app / installer.LAUNCHER)
        assert installer.registration() == (str(app / installer.MANIFEST), winreg.REG_SZ)
        version = installer.probe(app)
        assert version == os.environ.get("QWIN_EXPECTED_VERSION", version)
        # Exercise the real launcher twice. A direct ping and stale confirmation
        # never count as evidence of a live browser extension.
        pending = app / installer.NATIVE / "setup.pending"
        verified = app / installer.NATIVE / "setup.verified"
        for token in ("initial", "restart"):
            pending.write_text(token, encoding="ascii")
            with subprocess.Popen(
                [os.environ["COMSPEC"], "/d", "/c", r".\qwin_video_host.bat"],
                cwd=app / installer.NATIVE,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
            ) as host:

                def ping(**extra):
                    request = json.dumps(dict(type="ping", id="test", **extra)).encode()
                    host.stdin.write(struct.pack("<I", len(request)) + request)
                    host.stdin.flush()
                    size = int.from_bytes(host.stdout.read(4), "little")
                    return json.loads(host.stdout.read(size))

                assert "setupToken" not in ping()
                assert "setupToken" not in ping(yandexExtensionId="wrong")
                reply = ping(yandexExtensionId=installer.EXTENSION_ID, setupToken="stale")
                assert reply["setupToken"] == token and not verified.exists()
                assert ping(yandexExtensionId=installer.EXTENSION_ID, setupToken=token)["type"] == "pong"
                assert verified.read_text() == token and not pending.exists()
                host.stdin.close()
                assert host.wait(timeout=10) == 0
            assert installer.verify(False, timeout=0) == 2
            assert not verified.exists() and not pending.exists()
    finally:
        if installer.registration() is not None:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, installer.KEY)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="Qwin unpack ") as folder:
        with zipfile.ZipFile(sys.argv[1]) as bundle:
            bundle.extractall(folder)
        check_bundle(Path(folder) / "qwin-portable")
    print("Offline bundle checks passed. Real Yandex approval and restart still require manual testing.")
