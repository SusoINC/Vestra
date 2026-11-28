# Vestra — Contexto del proyecto (Claude Code & Antigravity)

## Qué es este proyecto
Aplicación web personal (PWA instalable, responsive móvil y escritorio, tema claro/oscuro/sistema) de **finanzas, presupuestos, préstamos/hipotecas, inversiones, vehículos y proyectos DIY**.
Nombre: **Vestra**. Usuario propietario: **Jesús Manuel Santiago** (`susoinc@gmail.com`).
Monorepo en `/Users/jmsantiago/Documents/Github/Vestra`.

---

## Stack

| Capa | Tecnología |
|---|---|
| Backend | Python 3.13 · Flask 3.1 · SQLAlchemy 2.0 · Alembic / Flask-Migrate |
| Base de datos | PostgreSQL 17 (LXC separado) |
| Auth | `flask-jwt-extended` · access 15 min · refresh 30 días · `bcrypt` |
| Scheduler / Cron | Cron en `VestraApp` (precios diarios, Euríbor mensual y sync bancario 08:00/22:30) · APScheduler listo |
| Import bancario | `pandas` + `xlrd` / `openpyxl` (Excel ING `.xls` y Excel repostajes) · Open Banking PSD2 (`Enable Banking`, RS256 JWT) |
| Datos de mercado | `yfinance` (acciones/ETFs/cripto/oro spot) · ECB Data Portal (Euríbor 1Y y DFR) |
| PDF export | WeasyPrint (dependencias instaladas, módulo #8 pendiente) |
| Frontend | React 18 · Vite 5 · React Router v6 · Tailwind CSS v3 · PWA |
| Estado global | Zustand (`authStore`, `financeStore`, `themeStore`) |
| Formularios | React Hook Form + Zod |
| Charts | Recharts + componentes propios (`CalendarHeatmap`, `Gauge`) |
| HTTP client | Axios con interceptor de refresh token automático |

---

## Infraestructura (Proxmox)

| LXC | IP | Contenido |
|---|---|---|
| VestraDB | `192.168.1.111` | PostgreSQL 17 · DB=`vestra` · user=`vestra` · pass=`vestra_secret_2026` |
| VestraApp | `192.168.1.112` | Python 3.13 · Node 20 · Gunicorn (puerto 5000) · Nginx (puerto 80) |

```bash
ssh vestradb   # acceso directo a la BD (clave ~/.ssh/vestra_lxc)
ssh vestraapp  # acceso directo a la app
```

**Rutas en VestraApp:**
- Código backend: `/opt/vestra/backend/`
- Frontend servido: `/opt/vestra/frontend/`
- Fuentes frontend: `/opt/vestra/frontend-src/`
- Venv Python: `/opt/vestra/venv/`
- Logs: `/var/log/vestra/` (`error.log`, `prices.log`, `euribor.log`, `bank_sync.log`)
- Config app: `/opt/vestra/backend/.env` + clave privada Open Banking `/opt/vestra/enable_banking.pem` (`chmod 600`, fuera de `/backend/` para protegerla de `rsync --delete`)
- Servicio: `systemctl restart vestra` / `systemctl reload nginx`

**Cron jobs activos en VestraApp (`crontab -l`):**
- `15 22 * * *` → `/opt/vestra/fetch_prices.sh` (precios de mercado diarios → `prices.log`)
- `0 6 3 * *` → `scripts/fetch_euribor.py` (Euríbor mensual del BCE el día 3 → `euribor.log`)
- `0 8 * * *` y `30 22 * * *` → `scripts/sync_banks.py` (Open Banking Enable Banking → `bank_sync.log`)

---

## Workflow (OBLIGATORIO respetar)
1. Editar código en el Mac local (`/Users/jmsantiago/Documents/Github/Vestra`).
2. Desplegar en `VestraApp` con `./deploy.sh [backend|frontend|all]` (`rsync` + `ssh` + migraciones/build).
3. El usuario valida en `http://192.168.1.112`.
4. El usuario confirma explícitamente (p. ej. *"ok, sube"*).
5. Hacer `git commit` + `git push origin main`.

**NUNCA hacer `git push` a GitHub sin confirmación explícita del usuario.**

---

## Usuarios

| Email | Contraseña | Rol |
|---|---|---|
| `susoinc@gmail.com` | (solo él la sabe) | **Usuario real — NO TOCAR sus datos sin confirmación explícita** |
| `admin@vestra.local` | `vestra123` | Usuario de test — datos de prueba |

**Regla de oro:** cualquier operación sobre datos de `susoinc@gmail.com` requiere confirmación explícita antes de ejecutarse.

---

## Convenciones de código

### Backend
- `from __future__ import annotations` en **TODOS** los ficheros con type hints (Python 3.13 en servidor, 3.9 en Mac).
- SQLAlchemy 2.x: `db.session.execute(select(...)).scalars().first()` — nunca `scalar_one_or_none()` en imports.
- Blueprints registrados en `backend/app/api/__init__.py` (`/api/v1/{auth,finance,investments,vehicles,projects,loans}`), sin imports circulares.
- Servicios en `backend/app/services/` — las rutas solo validan entrada y llaman a servicios.
- Respuestas API estándar: `{"data": ..., "meta": ..., "error": null}` usando `ok()`, `created()`, `error()` de `app/utils/responses.py`.

### Frontend
- El build del frontend se hace **en VestraApp** (Node 20), no en el Mac (no hay Node en Mac): usar `./deploy.sh frontend`.
- Componentes en `PascalCase`, hooks en `camelCase` con prefijo `use`.
- API centralizada en `frontend/src/api/` (un fichero por módulo: `auth`, `finance`, `investment`, `loan`, `vehicle`, `project`).
- Estado global con Zustand en `frontend/src/store/` (`authStore`, `financeStore`, `themeStore`).

---

## Estado de deliverables

| # | Deliverable | Estado |
|---|---|---|
| #1 | Infraestructura base (scaffolding, modelos, migraciones) | ✅ Completo |
| #1b | LXCs Proxmox configuradas y en producción | ✅ Completo |
| #2 | Auth JWT (register, login, refresh, me, logout) | ✅ Completo |
| #3a | Finance: import Excel ING, categorización inline con revisión explícita, split, edit | ✅ Completo |
| #3b | Finance: presupuestos (Análisis mes, Líneas, Ritmo, matriz anual) + Dashboard Recharts + mapa de calor + PWA + temas | ✅ Completo |
| #3c | Préstamos e hipotecas con Euríbor (fijo/variable/mixto, simulador amortización, `months` vs `act365`) | ✅ Completo |
| #4 | Inversiones (carteras, plataformas, operaciones, análisis símbolo, proyección, oro físico, precios) | ✅ Completo |
| #5 | Vehículos (repostajes/consumo, valoraciones con comparables, catálogo de mantenimiento con alertas) | ✅ Completo |
| #6 | Proyectos DIY (modelos creados en `models/project.py`, rutas/UI pendientes) | ⏳ Pendiente |
| #7 | Open Banking PSD2 con Enable Banking (ING España, sync automático 180d, vista previa y dedup cruzada) | ✅ Completo |
| #8 | Export PDF con WeasyPrint | ⏳ Pendiente |
| Migration | Importar datos legacy (MariaDB dump, 4.578 tx + inversiones + presupuestos) | ✅ Completo |

---

## Modelos de datos y reglas de negocio clave

### Flujo y estados de transacciones financieras
- **Import Excel ING / legacy** → crea movimientos pendientes (`type_id/class_id/category_id = NULL`) guardando sugerencias ING en `suggested_*_id` (nunca auto-aplicadas).
- **En `Pending.jsx`**, las sugerencias no se guardan hasta revisión explícita: botón `✓`, edición de cualquier campo (siempre que la fila esté completa), o *"Dar por buenas las N sugerencias"*.
- **4 estados mutuamente excluyentes:**
  - **Categorizado:** `category_id IS NOT NULL`
  - **Transferencia:** `type_id = 'T03'` (hecho sin requerir categoría)
  - **Histórico (`deprecated`):** `deprecated = TRUE` (pre-2026 sin categorizar, excluidos de cola; categorizarlo limpia `deprecated`)
  - **Pendiente (cola):** sin categoría, no `T03`, no `deprecated`, no `is_split`
- Helpers en `finance_service.py`: `_is_done()` / `_is_pending()`.
- **Splits:** padre `is_split=True` (excluido de reporting), hijos `parent_id=padre.id`, `is_split=False` (máximo 2 niveles).
- **Reporting siempre:** `WHERE is_split=FALSE AND (category_id IS NOT NULL OR type_id='T03')`.

### Catálogos
- `tx_type`: `T01`=Ingreso, `T02`=Gasto, `T03`=Transferencia, `T04`=Inversión, `T05`=Deuda, `T06`=Ahorro (migración `0008`).
- `tx_class`: `C01`=Fijo, `C02`=Variable, `C03`=Especial, `C04`=Deuda.
- `tx_category`: 35 categorías del legacy (`'1'`–`'35'`).
- `tx_subcategory`: por usuario y categoría `(user_id, category_id, label)`; combobox editable con creación al vuelo (`get_or_create_subcategory`).

### Préstamos e hipotecas (`loan_service.py`)
- Soporta `fixed`, `variable` (Euríbor + diferencial) y `mixed` (tramo fijo + variable), con escenarios de Euríbor y simulador de amortización anticipada (`plazo` vs `cuota`).
- Convención de devengo (`loans.day_count`, migración `0012`):
  - `months`: mes idealizado `TIN/12` (hipotecas).
  - `act365`: días reales `I = C·R·T/365` con primer periodo corto desde la firma y bisección para cuota constante (crédito al consumo).
- El primer vencimiento es siempre estrictamente posterior a `start_date`.

### Deduplicación de imports Excel ING
- Clave MD5 de `{iban}|{fecha}|{importe}|{descripción}|{categoría_ING}|{subcategoría_ING}|{comentario}|{saldo}`.
- El **saldo** discrimina dos pagos idénticos el mismo día en el mismo comercio. Re-importar es seguro e idempotente.

---

## Migraciones Alembic (head actual: `0013`)

```
0001 → Esquema inicial (26 tablas)
0002 → nullable type_id/class_id + seed catálogos (tipos, clases, 35 categorías)
0003 → Campos suggested_type/class/category_id en transactions
0004 → Flag deprecated en transactions (excluir históricos de la cola)
0005 → Tabla tx_subcategory + transactions.subcategory_id
0006 → type_id y subcategory_id en budgets
0007 → Granularidad de día (day) en budgets
0008 → Nuevo tipo tx_type T06 = Ahorro (savings)
0009 → Tablas loans y euribor_rates (préstamos/hipotecas + Euríbor)
0010 → Tabla vehicle_valuations (valoración de mercado de vehículos)
0011 → Catálogo de mantenimientos (mecánicos/legales) y filtro por combustible
0012 → Columna loans.day_count (convención months vs act365)
0013 → Columna accounts.external_uid (vínculo de cuentas Open Banking Enable Banking)
```

`./deploy.sh backend` ejecuta automáticamente `flask db upgrade`. Manualmente en `VestraApp`:
```bash
cd /opt/vestra/backend && set -a && . ./.env && set +a && /opt/vestra/venv/bin/flask db upgrade
```

---

## Notas técnicas importantes
- **Python en VestraApp es 3.13** (Debian 13 Trixie) y **PostgreSQL 17**; `pandas` requiere `2.3+` para wheels en 3.13.
- ING exporta `.xls` sin prefijo `ES` en el IBAN — el importer resuelve cuentas existentes por sufijo.
- `scalar_one_or_none()` falla si hay múltiples filas — usar `.scalars().first()`.
- WeasyPrint requiere `libpango`, `libcairo`, `libgdk-pixbuf` y `fonts-liberation` (ya instalados en `VestraApp`).
- **Datos legacy (migrados ✅):** 4.578 tx (2020–2026), 98 ops inversión, 4 carteras (`W01`–`W04`, PK global), 12 símbolos, 3 plataformas, 9.599 precios y 230 presupuestos en `susoinc@gmail.com`. Dump local en `/Users/jmsantiago/Downloads/legacy_dump.sql` (NO subir a git).
