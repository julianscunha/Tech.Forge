"""Fase 11 Slice 2 — CLI `techforge catalog build-index` command.

Generates index.json and .mod files from a modules directory.

Run:  pytest cli/tests/test_catalog_build_index.py -v
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from click.testing import CliRunner

ROOT = Path(__file__).parent.parent.parent
sys.path.insert(0, str(ROOT / "sdk" / "python"))
sys.path.insert(0, str(ROOT / "cli"))
sys.path.insert(0, str(ROOT / "core" / "backend"))

from techforge_cli.commands.catalog import catalog_cmd

pytestmark = pytest.mark.integration


@pytest.fixture()
def runner():
    return CliRunner()


@pytest.fixture()
def modules_dir(tmp_path):
    """Create a directory with 2 valid modules for testing."""
    modules_root = tmp_path / "modules"
    modules_root.mkdir()

    # Module 1: simple_module
    mod1 = modules_root / "simple_module"
    (mod1 / "backend").mkdir(parents=True)
    (mod1 / "frontend").mkdir(parents=True)
    (mod1 / "docs").mkdir(parents=True)
    (mod1 / "backend" / "api.py").write_text("router = None\n", encoding="utf-8")
    (mod1 / "frontend" / "main.js").write_text("export default {};\n", encoding="utf-8")
    (mod1 / "manifest.yaml").write_text(
        """
id: simple_module
name: Simple Module
version: 1.0.0
description: A simple test module
category: Examples
vendor: TestVendor
author: TestAuthor
module_type: application
""",
        encoding="utf-8",
    )

    # Module 2: another_module
    mod2 = modules_root / "another_module"
    (mod2 / "backend").mkdir(parents=True)
    (mod2 / "frontend").mkdir(parents=True)
    (mod2 / "docs").mkdir(parents=True)
    (mod2 / "backend" / "service.py").write_text("class Service: pass\n", encoding="utf-8")
    (mod2 / "frontend" / "app.js").write_text("export default {};\n", encoding="utf-8")
    (mod2 / "manifest.yaml").write_text(
        """
id: another_module
name: Another Module
version: 2.0.0
description: Another test module
category: Tools
vendor: TestVendor
author: TestAuthor
module_type: application
""",
        encoding="utf-8",
    )

    return modules_root


def test_build_index_creates_index_json(runner, modules_dir, tmp_path):
    """build-index command creates index.json with correct structure."""
    output_dir = tmp_path / "output"
    output_dir.mkdir()

    result = runner.invoke(
        catalog_cmd,
        ["build-index", str(modules_dir), "--output", str(output_dir)],
    )

    assert result.exit_code == 0, f"Command failed: {result.output}"

    # Check that index.json was created
    index_file = output_dir / "index.json"
    assert index_file.exists(), f"index.json not created in {output_dir}"

    # Parse and verify structure
    index_data = json.loads(index_file.read_text(encoding="utf-8"))
    assert "modules" in index_data
    assert len(index_data["modules"]) == 2


def test_build_index_generates_mod_files(runner, modules_dir, tmp_path):
    """build-index command generates .mod files for each module."""
    output_dir = tmp_path / "output"
    output_dir.mkdir()

    result = runner.invoke(
        catalog_cmd,
        ["build-index", str(modules_dir), "--output", str(output_dir)],
    )

    assert result.exit_code == 0

    # .mod files nest under a per-module folder (output_dir/<id>/<id>-<version>.mod)
    # so every version ever built for a module stays alongside its siblings —
    # a new PR/version never overwrites or orphans the previous one.
    mod_files = list(output_dir.glob("*/*.mod"))
    assert len(mod_files) == 2
    assert any("simple_module" in f.name for f in mod_files)
    assert any("another_module" in f.name for f in mod_files)
    assert (output_dir / "simple_module" / "simple_module-1.0.0.mod").exists()
    assert (output_dir / "another_module" / "another_module-2.0.0.mod").exists()


def test_build_index_correct_module_metadata(runner, modules_dir, tmp_path):
    """index.json contains correct metadata from manifests."""
    output_dir = tmp_path / "output"
    output_dir.mkdir()

    result = runner.invoke(
        catalog_cmd,
        ["build-index", str(modules_dir), "--output", str(output_dir)],
    )

    assert result.exit_code == 0

    index_data = json.loads((output_dir / "index.json").read_text(encoding="utf-8"))
    modules = {m["id"]: m for m in index_data["modules"]}

    # Verify simple_module metadata
    assert modules["simple_module"]["name"] == "Simple Module"
    assert modules["simple_module"]["version"] == "1.0.0"
    assert modules["simple_module"]["category"] == "Examples"
    assert modules["simple_module"]["vendor"] == "TestVendor"
    assert modules["simple_module"]["author"] == "TestAuthor"
    assert "simple_module-1.0.0.mod" in modules["simple_module"]["mod_url"]

    # Verify another_module metadata
    assert modules["another_module"]["name"] == "Another Module"
    assert modules["another_module"]["version"] == "2.0.0"
    assert modules["another_module"]["category"] == "Tools"


def test_build_index_includes_checksum(runner, modules_dir, tmp_path):
    """index.json includes checksum for each module."""
    output_dir = tmp_path / "output"
    output_dir.mkdir()

    result = runner.invoke(
        catalog_cmd,
        ["build-index", str(modules_dir), "--output", str(output_dir)],
    )

    assert result.exit_code == 0

    index_data = json.loads((output_dir / "index.json").read_text(encoding="utf-8"))
    modules = {m["id"]: m for m in index_data["modules"]}

    # Each module should have a checksum (SHA-256)
    assert "checksum" in modules["simple_module"]
    assert len(modules["simple_module"]["checksum"]) == 64  # SHA-256 hex length
    assert "checksum" in modules["another_module"]
    assert len(modules["another_module"]["checksum"]) == 64


def test_build_index_round_trip_validation(runner, modules_dir, tmp_path):
    """Generated .mod files are valid and readable."""
    import zipfile

    output_dir = tmp_path / "output"
    output_dir.mkdir()

    result = runner.invoke(
        catalog_cmd,
        ["build-index", str(modules_dir), "--output", str(output_dir)],
    )

    assert result.exit_code == 0

    # Each .mod file should be a valid ZIP with manifest.yaml
    for mod_file in output_dir.glob("*/*.mod"):
        try:
            with zipfile.ZipFile(mod_file) as zf:
                assert "manifest.yaml" in zf.namelist()
                # Manifest should be readable
                manifest_content = zf.read("manifest.yaml")
                assert len(manifest_content) > 0
        except zipfile.BadZipFile:
            pytest.fail(f"{mod_file.name} is not a valid ZIP archive")


def test_build_index_merges_with_existing_index_instead_of_overwriting(runner, tmp_path):
    """
    Regression: a single build-index run only ever sees the modules currently
    present in the source dir (e.g. Tech.Forge.Modules' submissions/, which
    only holds whatever is in-flight for this PR/merge). Overwriting
    index.json wholesale from that partial view would silently drop every
    previously-published module from the catalog. New entries must merge
    into (add/update by id), never replace, whatever index.json already had.
    """
    output_dir = tmp_path / "output"
    output_dir.mkdir()

    # Pre-existing published module — nested layout, as build-index itself
    # would have produced it in an earlier run.
    (output_dir / "already_published").mkdir()
    (output_dir / "already_published" / "already_published-1.0.0.mod").write_bytes(b"fake")
    (output_dir / "index.json").write_text(
        json.dumps({"modules": [{
            "id": "already_published",
            "name": "Already Published",
            "version": "1.0.0",
            "category": "Old",
            "vendor": "V",
            "author": "A",
            "description": "Published in a previous run.",
            "mod_url": "already_published/already_published-1.0.0.mod",
            "checksum": "0" * 64,
        }]}),
        encoding="utf-8",
    )

    # This run only has ONE module to build — a different one, as would
    # happen when only one module is currently in submissions/.
    source_dir = tmp_path / "submissions"
    source_dir.mkdir()
    new_mod = source_dir / "brand_new"
    (new_mod / "backend").mkdir(parents=True)
    (new_mod / "frontend").mkdir(parents=True)
    (new_mod / "manifest.yaml").write_text(
        "id: brand_new\nname: Brand New\nversion: 1.0.0\n"
        "description: A fresh module\ncategory: New\nvendor: V\nauthor: A\n",
        encoding="utf-8",
    )

    result = runner.invoke(
        catalog_cmd,
        ["build-index", str(source_dir), "--output", str(output_dir)],
    )
    assert result.exit_code == 0, result.output

    index_data = json.loads((output_dir / "index.json").read_text(encoding="utf-8"))
    ids = {m["id"] for m in index_data["modules"]}
    assert ids == {"already_published", "brand_new"}, (
        "build-index must merge with the existing index.json, not overwrite it"
    )
    # The untouched module's own .mod file must still be there too.
    assert (output_dir / "already_published" / "already_published-1.0.0.mod").exists()


def test_build_index_replaces_entry_for_updated_module(runner, tmp_path):
    """A module rebuilt with a newer version replaces its own index entry
    (by id) but leaves other modules' entries untouched."""
    output_dir = tmp_path / "output"
    output_dir.mkdir()
    (output_dir / "my_mod").mkdir()
    (output_dir / "index.json").write_text(
        json.dumps({"modules": [{
            "id": "my_mod", "name": "My Mod", "version": "1.0.0",
            "category": "C", "vendor": "V", "author": "A", "description": "D",
            "mod_url": "my_mod/my_mod-1.0.0.mod", "checksum": "0" * 64,
        }]}),
        encoding="utf-8",
    )

    source_dir = tmp_path / "submissions"
    mod_dir = source_dir / "my_mod"
    (mod_dir / "backend").mkdir(parents=True)
    (mod_dir / "frontend").mkdir(parents=True)
    (mod_dir / "manifest.yaml").write_text(
        "id: my_mod\nname: My Mod\nversion: 1.0.1\n"
        "description: Updated\ncategory: C\nvendor: V\nauthor: A\n",
        encoding="utf-8",
    )

    result = runner.invoke(
        catalog_cmd,
        ["build-index", str(source_dir), "--output", str(output_dir)],
    )
    assert result.exit_code == 0, result.output

    index_data = json.loads((output_dir / "index.json").read_text(encoding="utf-8"))
    assert len(index_data["modules"]) == 1
    assert index_data["modules"][0]["version"] == "1.0.1"
    # Old version's .mod file is untouched (history preserved on disk),
    # even though index.json now points at the new one.
    assert (output_dir / "my_mod" / "my_mod-1.0.1.mod").exists()


def test_build_index_publishes_signed_manifest_that_still_verifies(runner, modules_dir, tmp_path):
    """Módulo assinado: index.json leva publisher + manifest, e a assinatura verifica após o JSON."""
    import base64

    from app.module_trust.signature import (
        Ed25519SignatureProvider,
        SignatureStatus,
        canonical_manifest_bytes,
        generate_ed25519_keypair,
    )
    from techforge_cli.commands.module_trust import sign_module_cmd

    private_pem, public_pem = generate_ed25519_keypair()
    key = tmp_path / "k.pem"
    key.write_bytes(private_pem)
    signed = runner.invoke(sign_module_cmd, [str(modules_dir / "simple_module"), "--key", str(key),
                                             "--publisher", "acme"])
    assert signed.exit_code == 0, signed.output

    out = tmp_path / "output"
    result = runner.invoke(catalog_cmd, ["build-index", str(modules_dir), "--output", str(out)])
    assert result.exit_code == 0, result.output

    entries = {m["id"]: m for m in json.loads((out / "index.json").read_text(encoding="utf-8"))["modules"]}
    entry = entries["simple_module"]
    assert entry["publisher"] == "acme"
    assert "manifest" not in entries["another_module"]  # sem assinatura, nada muda

    manifest = entry["manifest"]
    status = Ed25519SignatureProvider().verify(
        canonical_manifest_bytes(manifest), base64.b64decode(manifest["signature"]), public_pem.decode())
    assert status == SignatureStatus.VALID


def test_signed_content_hash_matches_extracted_mod(runner, modules_dir, tmp_path):
    """content_hash calculado na fonte pelo sign-module bate com o .mod extraído (o que a instalação confere)."""
    import zipfile

    import yaml

    from app.module_trust.integrity import check_signed_content
    from app.module_trust.signature import generate_ed25519_keypair
    from techforge_cli.commands.module_trust import sign_module_cmd

    src = modules_dir / "simple_module"
    (src / "__pycache__").mkdir()
    (src / "__pycache__" / "x.pyc").write_bytes(b"junk")  # excluído pelo builder, não pode entrar no hash
    key = tmp_path / "k.pem"
    key.write_bytes(generate_ed25519_keypair()[0])
    assert runner.invoke(sign_module_cmd, [str(src), "--key", str(key)]).exit_code == 0

    out = tmp_path / "output"
    assert runner.invoke(catalog_cmd, ["build-index", str(modules_dir), "--output", str(out)]).exit_code == 0
    extracted = tmp_path / "x"
    with zipfile.ZipFile(next((out / "simple_module").glob("*.mod"))) as zf:
        # a instalação pula META-INF/ (safe_extract skip_prefix)
        zf.extractall(extracted, members=[n for n in zf.namelist() if not n.startswith("META-INF/")])
    raw = yaml.safe_load((extracted / "manifest.yaml").read_text(encoding="utf-8"))
    assert raw["content_hash"]
    check_signed_content(extracted, raw)

