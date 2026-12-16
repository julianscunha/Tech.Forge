"""Isola os testes do CLI dos dados reais: o SDK (importado por módulos de exemplo
nos testes) grava em $TECHFORGE_DATA_DIR/modules/installed/<id>/data."""
import os
import tempfile

os.environ.setdefault("TECHFORGE_DATA_DIR", tempfile.mkdtemp(prefix="techforge-cli-tests-"))
