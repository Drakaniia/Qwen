"""Windows setup tests use only a temporary directory and an in-memory registry."""

import importlib.util
import json
from pathlib import Path

import pytest

pytest.importorskip("winreg")
SCRIPT = Path(__file__).resolve().parents[2] / "scripts/portable/install.py"


@pytest.fixture
def setup(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("installer", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.SOURCE = tmp_path / "extracted"
    module.APP = tmp_path / "installed/app"
    for folder in ("extension", "python", "tools", module.NATIVE):
        (module.SOURCE / folder).mkdir(parents=True)
    registry = {"value": ("missing.json", 1)}
    monkeypatch.setattr(module, "registration", lambda: registry["value"])
    monkeypatch.setattr(module, "register", lambda value: registry.update(value=value))
    monkeypatch.setattr(module, "probe", lambda root: "1.0.4")
    return module


def test_repair_and_reinstall_keep_paths_stable(setup):
    for _ in range(2):
        setup.install()
        assert setup.registration() == (str(setup.APP / setup.MANIFEST), 1)
        manifest = json.loads((setup.APP / setup.MANIFEST).read_text())
        assert manifest["path"] == str(setup.APP / setup.LAUNCHER)
        assert manifest["allowed_origins"] == [f"chrome-extension://{setup.EXTENSION_ID}/"]
        assert not (setup.APP.parent / "app.previous").exists()


def test_unowned_folder_is_untouched(setup):
    setup.APP.mkdir(parents=True)
    with pytest.raises(RuntimeError, match="unrelated folder"):
        setup.install()
    assert setup.registration() == ("missing.json", 1)


def test_failed_registration_restores_previous_install_and_key(setup, monkeypatch):
    setup.install()
    previous = setup.APP / "previous-file"
    previous.touch()
    original = setup.register
    old_key = ("previous.json", 1)
    original(old_key)

    def fail_after_write(value):
        original(value)
        if value != old_key:
            raise PermissionError("registration failed")

    monkeypatch.setattr(setup, "register", fail_after_write)
    with pytest.raises(PermissionError):
        setup.install()
    assert previous.exists()
    assert setup.registration() == old_key


def test_direct_ping_and_old_receipt_cannot_verify_yandex(setup):
    setup.install()
    receipt = setup.APP / setup.NATIVE / "setup.verified"
    receipt.write_text("from last run")
    assert setup.verify(False, timeout=0) == 2
    assert not receipt.exists()
    assert not (receipt.parent / "setup.pending").exists()


def test_guided_setup_waits_for_new_acknowledgement(setup, monkeypatch):
    setup.install()
    calls = []
    monkeypatch.setattr(setup, "find_yandex", lambda: "browser.exe")
    monkeypatch.setattr(setup.subprocess, "Popen", calls.append)
    pending = setup.APP / setup.NATIVE / "setup.pending"
    monkeypatch.setattr(setup.time, "sleep", lambda _: pending.rename(pending.with_name("setup.verified")))
    assert setup.verify(True, timeout=3) == 0
    assert calls[0] == ["browser.exe", "chrome://extensions/"]
    assert calls[1][-1] == "/select," + str(setup.APP / "extension")
