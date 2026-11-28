# Vestra — Documentación Técnica y de Uso

> **Versión:** 0.9.5 · **Actualizado:** noviembre 2026  
> Documento vivo — refleja el estado real en producción (migración `0013`).

---

## 1. Qué es Vestra

Aplicación web personal (PWA instalable con diseño responsive móvil/escritorio y tema claro/oscuro/sistema) para gestionar:
- **Finanzas** — cuentas bancarias, importación ING, cola de categorización con revisión explícita, splits, subcategorías, dashboard con mapa de calor y presupuestos avanzados
- **Préstamos e hipotecas** — cuadros de amortización (fijo, variable, mixto), histórico y escenarios de Euríbor, simulador de amortización anticipada y devengo `months` / `act365`
- **Inversiones** — carteras, plataformas, operaciones (compra/venta/dividendo/oro físico), análisis por símbolo, proyección mensual y precios diarios de mercado
- **Vehículos** — repostajes con cálculo de consumo l/100km, valoraciones de mercado con comparables e histórico, y catálogo de mantenimientos con vencimientos y alertas
- **Proyectos DIY** *(pendiente #6)* — tareas, materiales, presupuesto y adjuntos

Acceso en red local: **http://192.168.1.112**

---

## 2. Arquitectura e Infraestructura

```
Tu Mac (código fuente)
    │
    ├── /backend   Flask 3 API REST
    └── /frontend  React 18 SPA (Vite)
         │
         └── ./deploy.sh (rsync + ssh) → VestraApp (192.168.1.112)
                                              │
                                              ├── Nginx :80 → sirve frontend (dist/)
                                              ├── Gunicorn :5000 → Flask API
                                              ├── Cron → fetch_prices.sh (22:15 diario)
                                              ├── Cron → fetch_euribor.py (06:00 día 3)
                                              ├── Cron → sync_banks.py (08:00 y 22:30 diario)
                                              └── ──────────────────────────────
                                                              │ SQL
                                                   VestraDB (192.168.1.111)
                                                     PostgreSQL 17 · DB: vestra
```

### Infraestructura Proxmox
| Componente | Detalle |
|---|---|
| `VestraDB` (`ssh vestradb`) | LXC Proxmox · `192.168.1.111` · PostgreSQL 17 · DB `vestra` |
| `VestraApp` (`ssh vestraapp`) | LXC Proxmox · `192.168.1.112` · Python 3.13 · Node 20 · Gunicorn · Nginx |
| Repositorio | `github.com/SusoINC/Vestra` |
| Despliegue | `./deploy.sh [backend\|frontend\|all]` |

### Stack técnico
| Capa | Tecnología |
|---|---|
| Backend | Python 3.13 · Flask 3.1 · SQLAlchemy 2.0 · Alembic / Flask-Migrate · Gunicorn |
| Auth | JWT (`flask-jwt-extended`, access 15 min + refresh 30 días) · `bcrypt` |
| Import & Mercado | `pandas` + `xlrd` / `openpyxl` · `yfinance` · ECB Data Portal API |
| Frontend | React 18 · Vite 5 · React Router v6 · Tailwind CSS v3 · Zustand · React Hook Form + Zod · Recharts |
| PDF | WeasyPrint *(dependencias instaladas, módulo #8 pendiente)* |

---

## 3. Estructura del proyecto

```
Vestra/
├── CLAUDE.md                 ← contexto y reglas del proyecto (fuente única de verdad)
├── AGENTS.md                 ← enlace para Antigravity (@[Vestra context](CLAUDE.md))
├── deploy.sh                 ← despliegue backend/frontend a VestraApp
├── docs/
│   └── TECHNICAL.md          ← este documento
├── backend/
│   ├── app/
│   │   ├── __init__.py       ← create_app() factory + JWT + error handlers
│   │   ├── config.py         ← DevelopmentConfig / ProductionConfig
│   │   ├── extensions.py     ← db, jwt, migrate, scheduler
│   │   ├── models/
│   │   │   ├── user.py       ← User
│   │   │   ├── finance.py    ← Account, Transaction, Tx*, Budget, RecurringRule, Loan, EuriborRate
│   │   │   ├── investment.py ← Wallet, Platform, Symbol, MarketPrice, WalletTransaction
│   │   │   ├── vehicle.py    ← Vehicle, VehicleValuation, FuelLog, MaintenanceType, ServiceRecord, …
│   │   │   └── project.py    ← DiyProject, DiyTask, Attachment
│   │   ├── api/
│   │   │   ├── __init__.py   ← registro blueprints /api/v1/*
│   │   │   ├── auth/         ← /api/v1/auth
│   │   │   ├── finance/      ← /api/v1/finance (cuentas, tx, import, budgets, dashboard)
│   │   │   ├── loan/         ← /api/v1/loans (préstamos, simulador, Euríbor)
│   │   │   ├── investment/   ← /api/v1/investments (portfolio, operaciones, símbolos, proyección)
│   │   │   ├── vehicle/      ← /api/v1/vehicles (vehículos, repostajes, mantenimiento, valoraciones)
│   │   │   └── project/      ← /api/v1/projects (pendiente #6)
│   │   ├── services/
│   │   │   ├── auth_service.py
│   │   │   ├── finance_service.py
│   │   │   ├── import_service.py
│   │   │   ├── enable_banking_service.py
│   │   │   ├── budget_service.py
│   │   │   ├── dashboard_service.py
│   │   │   ├── loan_service.py
│   │   │   ├── investment_service.py
│   │   │   ├── vehicle_service.py
│   │   │   └── maintenance_service.py
│   │   ├── tasks/            ← hooks APScheduler (futuro sync bancario)
│   │   └── utils/responses.py
│   ├── migrations/versions/  ← 0001 a 0013 (head actual: 0013)
│   ├── scripts/
│   │   ├── fetch_prices.py        ← precios de mercado (cron diario 22:15)
│   │   ├── fetch_euribor.py       ← Euríbor 1Y desde BCE (cron mensual día 3)
│   │   ├── sync_banks.py          ← sync Open Banking Enable Banking (cron 08:00 y 22:30)
│   │   ├── import_fuel_excel.py   ← importación histórica de repostajes desde Excel
│   │   ├── migrate_legacy.py      ← migración one-shot desde MariaDB legacy
│   │   └── seed_subcategories.py  ← población inicial de subcategorías
│   ├── requirements.txt
│   └── run.py
└── frontend/
    ├── public/               ← iconos PWA + manifest.webmanifest
    └── src/
        ├── api/              ← client.js, auth.js, finance.js, loan.js, investment.js, vehicle.js, project.js
        ├── components/       ← Sidebar, BottomNav, ProtectedRoute, MultiCategorySelect, charts/{CalendarHeatmap,Gauge}
        ├── layouts/          ← AppLayout.jsx (sidebar desktop + bottom nav móvil + toggle tema)
        ├── pages/
        │   ├── Login.jsx, Register.jsx
        │   ├── Dashboard.jsx              ← resumen anual, balance, ahorro y mapa de calor mensual
        │   ├── Accounts.jsx, Import.jsx
        │   ├── Pending.jsx                ← categorización inline con revisión explícita
        │   ├── Transactions.jsx, EditTransactions.jsx
        │   ├── Budgets.jsx                ← Análisis mes, Líneas, Ritmo y matriz anual
        │   ├── Loans.jsx, LoanDetail.jsx, EuriborHistory.jsx
        │   ├── Investments.jsx, InvestmentEntry.jsx, SymbolAnalysis.jsx
        │   └── Vehicles.jsx, VehicleDetail.jsx
        └── store/            ← authStore.js, financeStore.js, themeStore.js
```

---

## 4. Base de datos (PostgreSQL 17 · 29 tablas)

| Módulo | Tablas | Estado |
|---|---|---|
| Core | `users` | ✅ Activo |
| Finanzas | `accounts`, `bank_connections`, `tx_type`, `tx_class`, `tx_category`, `tx_subcategory`, `transactions`, `recurring_rules`, `budgets` | ✅ Activo (`bank_connections` en #7) |
| Préstamos | `loans`, `euribor_rates` | ✅ Activo |
| Inversiones | `wallets`, `platforms`, `symbols`, `wallet_transactions`, `market_prices` | ✅ Activo |
| Vehículos | `vehicles`, `vehicle_valuations`, `fuel_logs`, `maintenance_types`, `service_records`, `maintenance_alerts`, `restoration_projects`, `restoration_tasks`, `parts` | ✅ Activo (restauración futura) |
| Proyectos DIY | `diy_projects`, `diy_tasks`, `attachments` | ⏳ Modelos listos (#6) |

### Flujo de estados de una transacción

```
Excel ING / Migración legacy
    │
    ▼
Pendiente (category_id=NULL, type_id=NULL, class_id=NULL; suggested_*_id guardado)
    │
    ├── [Revisar ✓ / Editar → Guardar] → CATEGORIZADO (category_id IS NOT NULL)
    ├── [Tipo T03] → TRANSFERENCIA (hecho sin categoría)
    ├── [Split] → padre is_split=True (oculto) + hijos categorizados (máx. 2 niveles)
    └── [Pre-2026 sin tocar] → HISTÓRICO (deprecated=TRUE, fuera de cola)
```

* **Reporting:** siempre filtra `WHERE is_split=FALSE AND (category_id IS NOT NULL OR type_id='T03')`.
* **Catálogo `tx_type`:** `T01` Ingreso · `T02` Gasto · `T03` Transferencia · `T04` Inversión · `T05` Deuda · `T06` Ahorro.

---

## 5. API REST (`/api/v1/`)

Formato estándar de respuesta:
```json
{ "data": { ... }, "meta": { ... }, "error": null }
{ "data": null, "meta": null, "error": { "code": "...", "message": "..." } }
```

### Auth (`/api/v1/auth`)
* `POST /register` · `POST /login` · `POST /refresh` · `GET /me` · `POST /logout`

### Finance (`/api/v1/finance`)
* **Catálogos y cuentas:** `GET /catalogues` · `GET/POST /accounts` · `PUT/DELETE /accounts/:id`
* **Importación y Open Banking:** `POST /import/excel` (multipart `file`, `.xls` ING) · `GET /banking/status` · `GET /banking/aspsps` · `POST /banking/auth/start` · `POST /banking/auth/complete` · `POST /banking/connections/:id/sync` (`dry_run`, `date_from`) · `DELETE /banking/connections/:id`
* **Transacciones:** `GET /transactions` · `GET /transactions/all` · `GET /transactions/pending` · `PUT /transactions/:id/categorize` · `POST /transactions/categorize-bulk` · `PUT /transactions/:id` · `POST /transactions/:id/split` · `POST /transactions/:id/unsplit` · `DELETE /transactions/:id`
* **Presupuestos y dashboard:** `GET/POST /budgets` · `PUT/DELETE /budgets/:id` · `GET /budgets/comparison` · `GET /budgets/annual` · `GET /budgets/category-timeline` · `GET /dashboard`

### Loans (`/api/v1/loans`)
* `GET/POST /` · `GET/PUT/DELETE /:id` (`?scenario=...`) · `GET /:id/simulate` (`amount`, `mode=plazo|cuota`, `return`) · `GET /euribor/history`

### Investments (`/api/v1/investments`)
* **Resumen y análisis:** `GET /catalogues` · `GET /portfolio` · `GET /portfolio/timeseries` · `GET /projection` · `GET /wallets/summary` · `GET /platforms/summary` · `GET /types/summary` · `GET /symbols/:ticker`
* **Operaciones:** `GET/POST /operations` · `POST /operations/bulk` · `PUT/DELETE /operations/:id`

### Vehicles (`/api/v1/vehicles`)
* **Vehículos:** `GET/POST /` · `GET/PUT/DELETE /:id`
* **Repostajes:** `GET/POST /:id/fuel` · `PUT/DELETE /fuel/:log_id`
* **Valoraciones:** `GET/POST /:id/valuations` · `GET /:id/valuations/estimate` · `DELETE /valuations/:valuation_id`
* **Mantenimiento:** `GET/POST /maintenance/types` · `GET /maintenance/alerts` · `GET /:id/maintenance` · `GET/POST /:id/services` · `DELETE /services/:record_id` · `POST /:id/maintenance/:type_id/dismiss`

---

## 6. Guía rápida de uso por módulo

* **Importar y categorizar:** sube el `.xls` de ING en **Importar** (re-importar el mismo fichero es idempotente). En **Por categorizar**, las sugerencias de ING aparecen atenuadas hasta que pulsas `✓`, editas algún campo (con la fila completa) o usas *"Dar por buenas las N sugerencias"*, y luego guardas en bloque.
* **Dashboard y Presupuestos:** visión anual con ahorro separado (`T06`), mapa de calor mensual con bandas de gasto, matriz anual clicable, comparativa *Análisis mes* con drill-down, pestaña *Líneas* y *Ritmo* (estimado a fin de mes y margen).
* **Préstamos e hipotecas:** alta con fecha de contratación, día de pago (calcula automáticamente el primer recibo posterior), tipo (`Fijo` / `Variable` / `Mixto`) y convención de devengo (`Mensual TIN/12` para hipotecas o `Días reales act/365` para crédito al consumo). Incluye histórico del Euríbor con tipo de depósito del BCE (DFR) y simulador de amortización anticipada vs inversión.
* **Inversiones:** seguimiento multi-cartera y multi-plataforma (acciones, ETFs, cripto y oro físico en €/g), gráfico de evolución y P&L, análisis individual por símbolo y pestaña *Proyección* por escenarios mensuales.
* **Vehículos:** registro de repostajes y consumo medio, valoración de mercado con mediana de comparables e histórico, y plan de mantenimiento mecánico/legal filtrado por combustible con alertas por fecha o kilometraje.

---

## 7. Operación y desarrollo

### Despliegue habitual
```bash
# 1. Editar en el Mac local
# 2. Desplegar en VestraApp (ejecuta pip/alembic en backend y vite build + nginx reload en frontend)
./deploy.sh [backend|frontend|all]

# 3. Validar en http://192.168.1.112
# 4. Solo tras confirmación explícita:
git add ... && git commit -m "..." && git push origin main
```

### Comandos útiles en Proxmox
```bash
# Migraciones manuales (deploy.sh backend ya las ejecuta)
ssh vestraapp "cd /opt/vestra/backend && set -a && . ./.env && set +a && /opt/vestra/venv/bin/flask db upgrade"

# Consola PostgreSQL
ssh vestradb "sudo -u postgres psql -d vestra"

# Logs en VestraApp
ssh vestraapp "journalctl -u vestra -n 50 --no-pager"
ssh vestraapp "tail -n 50 /var/log/vestra/error.log /var/log/vestra/prices.log /var/log/vestra/euribor.log"
```

---

## 8. Pendiente en el roadmap

* **#6 — Proyectos DIY:** endpoints `/api/v1/projects`, CRUD de proyectos, tareas, presupuesto y adjuntos.
* **#8 — Exportación PDF:** informes mensuales con WeasyPrint.

---

## 9. Historial de cambios

| Fecha | Hito |
|---|---|
| Jun 2026 | **0.1 – 0.3a:** Infraestructura Proxmox, Auth JWT, importación Excel ING, categorización, splits, subcategorías y migración legacy (4.578 tx). |
| Jun 2026 | **#3b, #4, #5 (base):** Presupuestos y Dashboard Recharts, tipo Ahorro (`T06`), módulo de Inversiones (carteras, P&L, oro físico), módulo de Vehículos (repostajes), tema claro/oscuro y PWA móvil. |
| Jun 2026 | **#3c:** Módulo de Préstamos e hipotecas con Euríbor y simulador de amortización anticipada. |
| Jul 2026 | Presupuestos avanzados (*Análisis mes*, *Líneas*, *Ritmo*) y pestaña *Proyección* en Inversiones. |
| Ago 2026 | Valoraciones de mercado y mantenimiento con alertas en Vehículos; mapa de calor mensual en Dashboard. |
| Nov 2026 | Convención de devengo `act/365` en Préstamos (`0012`); revisión explícita de sugerencias en *Por categorizar*; **#7 Open Banking PSD2 con Enable Banking** (`0013`, sync automático de ING España 08:00/22:30, deduplicación cruzada con Excel y sugerencias por histórico). |
