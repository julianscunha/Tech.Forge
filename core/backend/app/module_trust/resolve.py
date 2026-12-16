"""
Shared Trust resolution core — used by both the on-demand
GET /modules/{id}/trust API and the install()/update() pipeline (TD-005).
"""
from __future__ import annotations

import base64
import logging
from pathlib import Path
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.module_trust.integrity import IntegrityStatus, verify_integrity
from app.module_trust.signature import (
    SignatureStatus,
    canonical_manifest_bytes,
    default_signature_provider,
)
from app.module_trust.trust import TrustLevel, TrustResolver
from app.services.publisher import PublisherService

logger = logging.getLogger(__name__)


async def _signature_check(raw_manifest: dict, db: AsyncSession) -> tuple[str, Optional[object]]:
    """(signature_status, publisher) do manifest: publisher pelo DB, assinatura pela chave dele."""
    publisher_field = raw_manifest.get("publisher")
    publisher_id = (publisher_field.get("id")
                    if isinstance(publisher_field, dict) else publisher_field)
    # Só string: manifest de catálogo vem de fora e um id lista/dict quebraria a query
    publisher = (await PublisherService.get_by_id(db, publisher_id)
                 if isinstance(publisher_id, str) and publisher_id else None)

    signature_value = raw_manifest.get("signature")
    try:
        signature_bytes = base64.b64decode(signature_value) if signature_value else None
    except (ValueError, TypeError):
        return SignatureStatus.INVALID.value, publisher
    signature_status = default_signature_provider.verify(
        data=canonical_manifest_bytes(raw_manifest), signature=signature_bytes,
        public_key=publisher.public_key if publisher else None,
    ).value
    # Assinatura só vale se cobrir os arquivos (content_hash conferido na instalação)
    if signature_status == SignatureStatus.VALID.value and not isinstance(raw_manifest.get("content_hash"), str):
        signature_status = SignatureStatus.INVALID.value
    return signature_status, publisher


async def resolve_catalog_trust(module_id: str, version: str,
                                signed_manifest: Optional[dict], db: AsyncSession) -> TrustLevel:
    """Trust de um pacote do catálogo ainda não instalado.

    Só a assinatura conta: sem arquivos no disco não há integridade a medir,
    e um catálogo qualquer pode declarar o publisher que quiser (o conteúdo
    do .mod é conferido contra o content_hash assinado na instalação). O manifest
    assinado precisa ser deste id e desta versão (impede reaproveitar a
    assinatura de outro pacote).
    """
    if not isinstance(signed_manifest, dict) or str(signed_manifest.get("id")) != module_id \
            or str(signed_manifest.get("version")) != version:
        return TrustLevel.UNVERIFIED
    try:
        signature_status, publisher = await _signature_check(signed_manifest, db)
    except Exception:  # catálogo malformado não pode derrubar a listagem inteira
        logger.warning("Falha ao verificar assinatura de %s no catálogo", module_id, exc_info=True)
        return TrustLevel.UNVERIFIED
    if signature_status != SignatureStatus.VALID.value:
        return TrustLevel.UNVERIFIED
    return TrustResolver.resolve(IntegrityStatus.VALID, publisher, signature_status)


async def resolve_module_trust(
    target_dir: Path, raw_manifest: dict, db: AsyncSession,
) -> tuple[TrustLevel, IntegrityStatus, str, Optional[object]]:
    """
    Resolve a module's TrustLevel from its on-disk integrity state, manifest
    signature, and a DB publisher lookup.

    Returns (trust_level, integrity_status, signature_status, publisher).
    """
    integrity_result = verify_integrity(target_dir)
    signature_status, publisher = await _signature_check(raw_manifest, db)

    trust_level = TrustResolver.resolve(integrity_result.status, publisher, signature_status)
    return trust_level, integrity_result.status, signature_status, publisher
