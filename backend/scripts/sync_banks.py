#!/usr/bin/env python3
"""
sync_banks.py — Sincroniza automáticamente todas las conexiones bancarias activas
de Enable Banking (PSD2) en Vestra.

Pensado para ejecutarse vía cron en VestraApp (p. ej. cada noche):
  30 22 * * * cd /opt/vestra/backend && set -a && . ./.env && set +a && /opt/vestra/venv/bin/python scripts/sync_banks.py >> /var/log/vestra/bank_sync.log 2>&1
"""
from __future__ import annotations

import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import create_app
from app.services import enable_banking_service


def main() -> int:
    app = create_app(os.environ.get("FLASK_ENV", "production"))
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    with app.app_context():
        if not enable_banking_service.is_configured():
            print(f"[{ts}] Enable Banking no configurado — omitiendo.")
            return 0
        results = enable_banking_service.sync_all_active_connections()
        if not results:
            print(f"[{ts}] Sin conexiones activas.")
            return 0
        errors = 0
        for r in results:
            if r["status"] == "ok":
                print(
                    f"[{ts}] OK {r['institution']}: "
                    f"+{r['new']} nuevos, {r['skipped']} omitidos"
                )
            elif r["status"] == "expired":
                print(f"[{ts}] EXPIRED connection {r['connection_id']}: requiere renovar consentimiento")
            else:
                errors += 1
                print(f"[{ts}] ERROR {r.get('institution')}: {r.get('error')}")
        return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
