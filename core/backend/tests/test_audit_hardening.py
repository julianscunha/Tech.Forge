"""Regressões da auditoria de segurança: id de módulo como caminho, CSRF/DNS rebinding,
hook uninstall(), troca atômica no update/remove, ordem de versão e nome de arquivo."""
from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from app.package_manager.enums import InstallStatus, RemoveStatus, UpdateStatus
from app.package_manager.manager import PackageManager, _valid_id
from app.package_manager.repository import _mod_version, _safe_name
from tests.test_phase4 import MANIFEST_BASE, make_mod_file

pytestmark = pytest.mark.integration


def _pm(tmp_path: Path) -> PackageManager:
    return PackageManager(installed_path=tmp_path / "installed", cache_path=tmp_path / "cache")


@pytest.mark.parametrize("module_id,ok", [
    ("hello_world", True), ("a1", True),
    ("..\\..\\core", False), ("../core", False), ("Hello", False), ("a", False), ("", False),
])
def test_valid_id(module_id, ok):
    assert _valid_id(module_id) is ok


def test_safe_name_strips_directories():
    assert _safe_name("..\\..\\evil.mod") == "evil.mod"
    assert _safe_name("../../evil.mod") == "evil.mod"
    assert _safe_name("") == "package.mod"


def test_latest_version_is_numeric_not_alphabetic():
    files = [Path("m-1.9.0.mod"), Path("m-1.10.0.mod"), Path("m-1.2.0.mod")]
    assert max(files, key=_mod_version).name == "m-1.10.0.mod"


def test_install_rejects_traversal_id(tmp_path):
    pm = _pm(tmp_path)
    mod = make_mod_file(tmp_path, {**MANIFEST_BASE, "id": "ok_mod"})
    # Reempacota com id malicioso no manifest
    import zipfile
    bad = tmp_path / "bad.mod"
    with zipfile.ZipFile(mod) as src, zipfile.ZipFile(bad, "w") as dst:
        for item in src.infolist():
            data = src.read(item)
            if item.filename == "manifest.yaml":
                data = data.replace(b"id: ok_mod", b"id: ..\\\\..\\\\escaped")
            dst.writestr(item, data)
    result = asyncio.run(pm.install(bad))
    assert result.status == InstallStatus.FAILED
    assert not (tmp_path / "escaped").exists()


def test_remove_and_update_reject_traversal_id(tmp_path):
    pm = _pm(tmp_path)
    victim = tmp_path / "victim"
    victim.mkdir()
    (pm._installed).mkdir(parents=True, exist_ok=True)
    assert asyncio.run(pm.remove("..\\victim")).status == RemoveStatus.FAILED
    assert asyncio.run(pm.remove("../victim")).status == RemoveStatus.FAILED
    assert victim.is_dir()
    mod = make_mod_file(tmp_path, {**MANIFEST_BASE, "id": "ok_mod"})
    assert asyncio.run(pm.update("../victim", mod)).status == UpdateStatus.FAILED


def test_update_rejects_package_with_other_id(tmp_path):
    pm = _pm(tmp_path)
    asyncio.run(pm.install(make_mod_file(tmp_path / "a", {**MANIFEST_BASE, "id": "mod_a"})))
    other = make_mod_file(tmp_path / "b", {**MANIFEST_BASE, "id": "mod_b", "version": "9.0.0"})
    result = asyncio.run(pm.update("mod_a", other))
    assert result.status == UpdateStatus.FAILED
    assert (pm._installed / "mod_a" / "manifest.yaml").is_file()


def test_update_failure_restores_previous_version(tmp_path, monkeypatch):
    pm = _pm(tmp_path)
    asyncio.run(pm.install(make_mod_file(tmp_path / "v1", {**MANIFEST_BASE, "id": "mod_u"})))
    (pm._installed / "mod_u" / "data").mkdir(exist_ok=True)
    (pm._installed / "mod_u" / "data" / "keep.txt").write_text("x")

    async def boom(*a, **k):
        raise RuntimeError("migration failed")
    monkeypatch.setattr("app.package_manager.config_migration.run_config_migration", boom)
    new = make_mod_file(tmp_path / "v2", {**MANIFEST_BASE, "id": "mod_u", "version": "2.0.0"})
    result = asyncio.run(pm.update("mod_u", new))
    assert result.status == UpdateStatus.FAILED
    assert "version: 1.0.0" in (pm._installed / "mod_u" / "manifest.yaml").read_text()
    assert (pm._installed / "mod_u" / "data" / "keep.txt").read_text() == "x"


def test_uninstall_hook_runs_inside_event_loop(tmp_path):
    pm = _pm(tmp_path)
    mod_dir = pm._installed / "hook_mod"
    (mod_dir / "backend").mkdir(parents=True)
    marker = tmp_path / "uninstalled.txt"
    (mod_dir / "manifest.yaml").write_text("id: hook_mod\nentry_backend: backend/main.py\n")
    (mod_dir / "backend" / "main.py").write_text(
        "class M:\n"
        "    async def uninstall(self):\n"
        f"        open({str(marker)!r}, 'w').write('ok')\n"
        "module = M()\n", encoding="utf-8")
    asyncio.run(pm._call_uninstall_hook("hook_mod", entry=object()))
    assert marker.read_text() == "ok"


class TestCrossOriginGuard:
    @pytest.fixture()
    def client(self):
        from fastapi.testclient import TestClient
        from app.main import app
        with TestClient(app) as c:
            yield c

    def test_foreign_origin_write_is_blocked(self, client):
        r = client.post("/api/v1/marketplace/import", headers={"Origin": "https://evil.example"},
                        files={"file": ("x.mod", b"not a zip")})
        assert r.status_code == 403

    def test_same_origin_write_passes_guard(self, client):
        r = client.post("/api/v1/marketplace/import", headers={"Origin": "http://127.0.0.1:8000"},
                        files={"file": ("x.mod", b"not a zip")})
        assert r.status_code != 403

    def test_foreign_origin_read_is_allowed(self, client):
        assert client.get("/api/v1/health", headers={"Origin": "https://evil.example"}).status_code == 200

    def test_rebinding_host_is_rejected(self, client):
        assert client.get("/api/v1/health", headers={"Host": "evil.example"}).status_code == 400


def test_trust_list_includes_disabled_modules(monkeypatch):
    from app.module_engine.enums import ModuleStatus
    from app.module_trust import service

    class E:
        def __init__(self, module_id, status):
            self.module_id, self.status, self.manifest_raw = module_id, status, {}

    class R:
        def all(self):
            return [E("a", ModuleStatus.INSTALLED), E("b", ModuleStatus.DISABLED),
                    E("c", ModuleStatus.INVALID)]

    async def fake(module_id, *args):
        return module_id
    monkeypatch.setattr(service, "get_module_trust_result", fake)
    assert asyncio.run(service.list_all_module_trust(R(), None)) == ["a", "b"]


def test_failed_remove_keeps_module_and_skips_uninstall_hook(tmp_path, monkeypatch):
    pm = _pm(tmp_path)
    asyncio.run(pm.install(make_mod_file(tmp_path / "r", {**MANIFEST_BASE, "id": "mod_r"})))
    marker = tmp_path / "uninstalled.txt"
    (pm._installed / "mod_r" / "backend" / "main.py").write_text(
        "class M:\n"
        "    async def uninstall(self):\n"
        f"        open({str(marker)!r}, 'w').write('ok')\n"
        "module = M()\n", encoding="utf-8")

    def locked(self, target):  # simula arquivo aberto no Windows
        raise PermissionError("in use")
    monkeypatch.setattr(Path, "rename", locked)
    assert asyncio.run(pm.remove("mod_r")).status == RemoveStatus.FAILED
    assert (pm._installed / "mod_r" / "manifest.yaml").is_file()
    assert not marker.exists()


def test_suite_never_runs_against_real_user_data():
    """Mesmo com TECHFORGE_DATA_DIR herdado do Core, a suíte usa um diretório temporário."""
    import os
    import tempfile

    from app.core.settings import settings

    if os.environ.get("TECHFORGE_TEST_DATA_DIR"):
        pytest.skip("diretório de teste escolhido explicitamente")
    assert Path(settings.MODULES_INSTALLED_PATH).resolve().is_relative_to(Path(tempfile.gettempdir()).resolve())
