"""Caminho padrão dos dados de um módulo."""
from __future__ import annotations

import os
from pathlib import Path


def module_data_dir(module_id: str) -> Path:
    # O Core exporta TECHFORGE_DATA_DIR com o diretório que resolveu; sem ele (SDK usado
    # fora do Core), cai no CWD como antes.
    base = Path(os.environ.get("TECHFORGE_DATA_DIR", "."))
    return base / "modules" / "installed" / module_id / "data"
