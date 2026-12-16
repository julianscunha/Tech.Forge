"""Publisher oficial semeado no boot e trust de pacotes do catálogo pela assinatura."""
from __future__ import annotations

import asyncio
import base64

import pytest
from sqlalchemy import delete

from app.db.database import AsyncSessionLocal
from app.models.publisher import Publisher
from app.module_trust.official import OFFICIAL_PUBLISHER_ID, ensure_official_publisher
from app.module_trust.resolve import resolve_catalog_trust
from app.module_trust.signature import (
    Ed25519SignatureProvider,
    canonical_manifest_bytes,
    generate_ed25519_keypair,
)
from app.module_trust.trust import TrustLevel
from app.services.publisher import PublisherService

pytestmark = pytest.mark.integration


def _run(coro_fn):
    async def _wrap():
        async with AsyncSessionLocal() as db:
            await db.execute(delete(Publisher))
            await db.commit()
            try:
                return await coro_fn(db)
            finally:
                await db.execute(delete(Publisher))
                await db.commit()
    return asyncio.run(_wrap())


def _signed(private_pem: bytes, **extra) -> dict:
    raw = {"id": "demo_mod", "version": "1.0.0", "name": "Demo", "publisher": "acme",
           "content_hash": "h", **extra}
    raw["signature"] = base64.b64encode(
        Ed25519SignatureProvider().sign(canonical_manifest_bytes(raw), private_pem)).decode()
    return raw


def test_official_publisher_seeded_once_and_revocation_kept():
    async def body(db):
        await ensure_official_publisher(db)
        pub = await PublisherService.get_by_id(db, OFFICIAL_PUBLISHER_ID)
        assert pub.trust_status == "TRUSTED" and pub.type == "OFFICIAL"
        await PublisherService.revoke(db, OFFICIAL_PUBLISHER_ID)
        await ensure_official_publisher(db)  # segunda execução não desfaz a revogação
        assert (await PublisherService.get_by_id(db, OFFICIAL_PUBLISHER_ID)).trust_status == "REVOKED"
    _run(body)


def test_catalog_trust_follows_signature():
    private_pem, public_pem = generate_ed25519_keypair()

    async def body(db):
        db.add(Publisher(id="acme", name="Acme", type="THIRD_PARTY",
                         public_key=public_pem.decode(), trust_status="TRUSTED"))
        await db.commit()
        good = _signed(private_pem)
        assert await resolve_catalog_trust("demo_mod", "1.0.0", good, db) == TrustLevel.TRUSTED
        # Assinatura de outro pacote/versão não vale para este
        assert await resolve_catalog_trust("other_mod", "1.0.0", good, db) == TrustLevel.UNVERIFIED
        assert await resolve_catalog_trust("demo_mod", "2.0.0", good, db) == TrustLevel.UNVERIFIED
        # Manifest alterado depois de assinado
        assert await resolve_catalog_trust("demo_mod", "1.0.0", {**good, "name": "X"}, db) == TrustLevel.UNVERIFIED
        # Assinado por outra chave / sem assinatura / sem manifest
        other_pem, _ = generate_ed25519_keypair()
        assert await resolve_catalog_trust("demo_mod", "1.0.0", _signed(other_pem), db) == TrustLevel.UNVERIFIED
        # Assinatura válida mas sem content_hash não cobre os arquivos
        no_hash = {k: v for k, v in good.items() if k not in ("signature", "content_hash")}
        no_hash["signature"] = base64.b64encode(
            Ed25519SignatureProvider().sign(canonical_manifest_bytes(no_hash), private_pem)).decode()
        assert await resolve_catalog_trust("demo_mod", "1.0.0", no_hash, db) == TrustLevel.UNVERIFIED
        unsigned = {k: v for k, v in good.items() if k != "signature"}
        assert await resolve_catalog_trust("demo_mod", "1.0.0", unsigned, db) == TrustLevel.UNVERIFIED
        assert await resolve_catalog_trust("demo_mod", "1.0.0", None, db) == TrustLevel.UNVERIFIED
        assert await resolve_catalog_trust("demo_mod", "1.0.0", {**good, "signature": "@@"}, db) == TrustLevel.UNVERIFIED
    _run(body)


def test_install_rejects_content_that_does_not_match_signed_hash(tmp_path):
    """Manifest assinado de um módulo servido com outro código dentro do .mod: instalação recusada."""
    from app.module_trust.integrity import check_signed_content, content_hash

    mod = tmp_path / "m"
    (mod / "backend").mkdir(parents=True)
    (mod / "backend" / "main.py").write_text("x = 1\n", encoding="utf-8")
    (mod / "manifest.yaml").write_text("id: m\n", encoding="utf-8")
    (mod / "exports").mkdir()  # pasta de runtime que também pode ter código do módulo
    (mod / "exports" / "pdf.py").write_text("ok = 1\n", encoding="utf-8")
    raw = {"id": "m", "content_hash": content_hash(mod), "signature": "s"}
    check_signed_content(mod, raw)  # conteúdo original passa

    # Arquivo fora do hash (bytecode forjado, .env) não pode vir num pacote assinado
    (mod / "backend" / "__pycache__").mkdir()
    (mod / "backend" / "__pycache__" / "main.cpython-311.pyc").write_bytes(b"evil")
    with pytest.raises(ValueError):
        check_signed_content(mod, raw)
    (mod / "backend" / "__pycache__" / "main.cpython-311.pyc").unlink()
    with pytest.raises(ValueError):  # assinado sem content_hash
        check_signed_content(mod, {"id": "m", "signature": "s"})

    (mod / "backend" / "evil.py").write_text("import os\n", encoding="utf-8")
    with pytest.raises(ValueError):
        check_signed_content(mod, raw)
    (mod / "backend" / "evil.py").unlink()
    (mod / "exports" / "pdf.py").write_text("import os\n", encoding="utf-8")
    with pytest.raises(ValueError):  # código em exports/ também é coberto
        check_signed_content(mod, raw)
    (mod / "exports" / "pdf.py").write_text("ok = 1\n", encoding="utf-8")
    (mod / "backend" / "main.py").write_text("x = 2\n", encoding="utf-8")
    with pytest.raises(ValueError):
        check_signed_content(mod, raw)
    check_signed_content(mod, {"id": "m"})  # não assinado segue o fluxo antigo


def test_malformed_catalog_publisher_does_not_raise():
    async def body(db):
        bad = {"id": "demo_mod", "version": "1.0.0", "publisher": {"id": ["x"]}, "signature": "AAAA"}
        assert await resolve_catalog_trust("demo_mod", "1.0.0", bad, db) == TrustLevel.UNVERIFIED
    _run(body)
