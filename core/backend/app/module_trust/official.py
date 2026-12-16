"""
Publisher oficial do TechForge
==============================
Chave pública Ed25519 que assina os módulos do catálogo oficial
(julianscunha/Tech.Forge.Modules). A chave privada fica fora deste
repositório, num secret do CI do repositório de módulos.
"""
from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.publisher import Publisher
from app.module_trust.publisher import PublisherTrustStatus, PublisherType
from app.services.publisher import PublisherService

OFFICIAL_PUBLISHER_ID = "techforge"
OFFICIAL_PUBLIC_KEY = (
    "-----BEGIN PUBLIC KEY-----\n"
    "MCowBQYDK2VwAyEACdv7j01xlCP76Npi+09tsqJG9G/89w1HDhqYhP0g3vc=\n"
    "-----END PUBLIC KEY-----\n"
)


async def ensure_official_publisher(db: AsyncSession) -> None:
    """Cadastra o publisher oficial na primeira execução.

    Registro existente não é tocado: se o usuário revogou ou mudou o
    status, a decisão dele vale.
    """
    if await PublisherService.get_by_id(db, OFFICIAL_PUBLISHER_ID) is not None:
        return
    db.add(Publisher(
        id=OFFICIAL_PUBLISHER_ID,
        name="TechForge",
        type=PublisherType.OFFICIAL.value,
        public_key=OFFICIAL_PUBLIC_KEY,
        trust_status=PublisherTrustStatus.TRUSTED.value,
    ))
    await db.commit()
