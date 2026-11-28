import { useEffect, useState, useCallback } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import financeApi from "../api/finance";
import useFinanceStore from "../store/financeStore";
import { fmtEUR } from "../utils/format";

const ACCOUNT_TYPES = [
  { value: "checking", label: "Cuenta corriente" },
  { value: "savings",  label: "Cuenta ahorro" },
  { value: "cash",     label: "Efectivo" },
  { value: "card",     label: "Tarjeta" },
];

const STATUS_BADGE = {
  new:             { label: "Nuevo",            cls: "bg-green-500/20 text-green-300 border-green-500/30" },
  duplicate_excel: { label: "Ya en Excel",      cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  duplicate_api:   { label: "Ya sincronizado",  cls: "bg-navy-700 text-navy-300 border-navy-600" },
  pending_bank:    { label: "Retenido en banco",cls: "bg-purple-500/15 text-purple-300 border-purple-500/30" },
};

const inputCls = "w-full bg-navy-900 border border-navy-600 text-white rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-champagne focus:ring-1 focus:ring-champagne transition";
const labelCls = "block text-navy-300 text-sm font-medium mb-1";

function AccountModal({ account, onClose, onSaved }) {
  const { register, handleSubmit, formState: { isSubmitting } } = useForm({
    defaultValues: account || { type: "checking", country: "ES", balance: 0 },
  });

  const onSubmit = async (data) => {
    try {
      if (account) {
        await financeApi.updateAccount(account.id, data);
      } else {
        await financeApi.createAccount(data);
      }
      onSaved();
    } catch (e) {
      alert(e.response?.data?.error?.message || "Error guardando cuenta");
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-navy-800 rounded-2xl border border-navy-700 w-full max-w-md p-6">
        <h2 className="text-white font-semibold text-lg mb-5">
          {account ? "Editar cuenta" : "Nueva cuenta"}
        </h2>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className={labelCls}>Nombre *</label>
            <input {...register("name", { required: true })} placeholder="ING Nómina" className={inputCls} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Tipo</label>
              <select {...register("type")} className={inputCls}>
                {ACCOUNT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>País</label>
              <input {...register("country")} placeholder="ES" maxLength={2} className={inputCls} />
            </div>
          </div>
          <div>
            <label className={labelCls}>IBAN</label>
            <input {...register("iban")} placeholder="ES12 1234 5678 9012 3456 7890" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Saldo actual (€)</label>
            <input type="number" step="0.01" {...register("balance")} className={inputCls} />
          </div>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose}
              className="flex-1 border border-navy-600 text-navy-300 hover:text-white rounded-lg py-2 text-sm transition">
              Cancelar
            </button>
            <button type="submit" disabled={isSubmitting}
              className="flex-1 bg-champagne hover:bg-champagne-light text-[#0a1020] font-semibold rounded-lg py-2 text-sm transition disabled:opacity-60">
              {isSubmitting ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Modal: Conectar / Renovar banco (Enable Banking PSD2) ───────────────────
function ConnectBankModal({ initialBank = "ING", onClose, onConnected }) {
  const [aspsps, setAspsps] = useState([{ name: "ING", country: "ES", maximum_consent_validity: 15552000 }]);
  const [bankName, setBankName] = useState(initialBank);
  const [authData, setAuthData] = useState(null);
  const [callbackInput, setCallbackInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    financeApi.getBankingAspsps("ES")
      .then((r) => {
        if (r.data.data?.length) setAspsps(r.data.data);
      })
      .catch(() => {});
  }, []);

  const handleStart = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await financeApi.startBankingAuth({ aspsp_name: bankName, country: "ES" });
      const data = r.data.data;
      setAuthData(data);
      if (data.url) window.open(data.url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setErr(e.response?.data?.error?.message || "No se pudo iniciar la autorización");
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async (e) => {
    e.preventDefault();
    if (!callbackInput.trim()) return;
    setBusy(true);
    setErr("");
    try {
      const r = await financeApi.completeBankingAuth({
        callback_url: callbackInput.trim(),
        aspsp_name: bankName,
        country: "ES",
      });
      onConnected(r.data.data);
    } catch (ex) {
      setErr(ex.response?.data?.error?.message || "No se pudo completar la vinculación");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/65 flex items-center justify-center z-50 p-4">
      <div className="bg-navy-800 rounded-2xl border border-navy-700 w-full max-w-lg p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-white font-semibold text-lg">🔗 Conectar banco (Open Banking)</h2>
          <button onClick={onClose} className="text-navy-400 hover:text-white text-sm">✕</button>
        </div>

        {!authData ? (
          <div className="space-y-4">
            <p className="text-navy-300 text-sm">
              Conecta tu cuenta mediante PSD2 oficial (Enable Banking). Vestra nunca ve tus credenciales:
              autorizas directamente en la app del banco para un periodo de hasta 180 días.
            </p>
            <div>
              <label className={labelCls}>Entidad bancaria (España)</label>
              <select value={bankName} onChange={(e) => setBankName(e.target.value)} className={inputCls}>
                {aspsps.map((a) => (
                  <option key={`${a.name}-${a.bic || ""}`} value={a.name}>
                    {a.name}{a.maximum_consent_validity ? ` (${Math.round(a.maximum_consent_validity / 86400)} días)` : ""}
                  </option>
                ))}
              </select>
            </div>
            {err && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{err}</p>}
            <div className="flex gap-3 pt-2">
              <button type="button" onClick={onClose}
                className="flex-1 border border-navy-600 text-navy-300 hover:text-white rounded-lg py-2 text-sm transition">
                Cancelar
              </button>
              <button onClick={handleStart} disabled={busy}
                className="flex-1 bg-champagne hover:bg-champagne-light text-[#0a1020] font-semibold rounded-lg py-2 text-sm transition disabled:opacity-60">
                {busy ? "Generando enlace…" : `Abrir autorización en ${bankName}`}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleComplete} className="space-y-4">
            <div className="bg-navy-900/70 border border-navy-700 rounded-xl p-3.5 text-xs text-navy-300 space-y-2">
              <p className="text-white font-medium">Paso 1 — Autoriza en {bankName}</p>
              <p>
                Se ha abierto una pestaña con el login oficial de {bankName} (consentimiento de{" "}
                <span className="text-champagne font-medium">{authData.valid_days} días</span>).
                Si el navegador bloqueó la ventana, ábrela aquí:
              </p>
              <a href={authData.url} target="_blank" rel="noopener noreferrer"
                className="inline-block text-champagne hover:underline font-medium">
                ↗ Abrir página de autorización de {bankName}
              </a>
            </div>

            <div className="bg-navy-900/70 border border-navy-700 rounded-xl p-3.5 text-xs text-navy-300 space-y-2">
              <p className="text-white font-medium">Paso 2 — Pega la URL de vuelta</p>
              <p>
                Tras aprobar en la app de {bankName}, el navegador irá a{" "}
                <code className="text-navy-200">{authData.redirect_url}?code=...</code>{" "}
                (es normal que muestre «no se puede conectar»). Copia la URL completa de la barra de
                direcciones y pégala abajo:
              </p>
              <input
                value={callbackInput}
                onChange={(e) => setCallbackInput(e.target.value)}
                placeholder="https://localhost/bank/callback?code=..."
                className={inputCls}
                autoFocus
              />
            </div>

            {err && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{err}</p>}

            <div className="flex gap-3 pt-1">
              <button type="button" onClick={onClose}
                className="flex-1 border border-navy-600 text-navy-300 hover:text-white rounded-lg py-2 text-sm transition">
                Cancelar
              </button>
              <button type="submit" disabled={busy || !callbackInput.trim()}
                className="flex-1 bg-champagne hover:bg-champagne-light text-[#0a1020] font-semibold rounded-lg py-2 text-sm transition disabled:opacity-50">
                {busy ? "Vinculando…" : "Completar vinculación"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ── Modal: Vista previa y sincronización de movimientos ──────────────────────
function SyncPreviewModal({ connection, onClose, onSynced }) {
  const defaultDate = connection.accounts?.[0]?.default_date_from || "";
  const [dateFrom, setDateFrom] = useState(defaultDate);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const [importedRes, setImportedRes] = useState(null);
  const [err, setErr] = useState("");

  const runPreview = useCallback(async (customDate) => {
    setLoading(true);
    setErr("");
    setImportedRes(null);
    try {
      const r = await financeApi.syncBankConnection(connection.id, {
        dry_run: true,
        date_from: customDate || undefined,
      });
      setResult(r.data.data);
    } catch (e) {
      setErr(e.response?.data?.error?.message || "Error consultando el banco");
    } finally {
      setLoading(false);
    }
  }, [connection.id]);

  useEffect(() => { runPreview(defaultDate); }, [runPreview, defaultDate]);

  const handleImport = async () => {
    setImporting(true);
    setErr("");
    try {
      const r = await financeApi.syncBankConnection(connection.id, {
        dry_run: false,
        date_from: dateFrom || undefined,
      });
      setImportedRes(r.data.data);
      onSynced(r.data.data);
    } catch (e) {
      setErr(e.response?.data?.error?.message || "Error importando movimientos");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/65 flex items-center justify-center z-50 p-4">
      <div className="bg-navy-800 rounded-2xl border border-navy-700 w-full max-w-3xl max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-navy-700">
          <div>
            <h2 className="text-white font-semibold text-lg">
              Sincronizar {connection.institution_name}
            </h2>
            <p className="text-navy-400 text-xs mt-0.5">
              Vista previa de solo lectura — nada se guarda hasta que pulses «Importar».
            </p>
          </div>
          <button onClick={onClose} className="text-navy-400 hover:text-white text-sm">✕</button>
        </div>

        <div className="px-6 py-3 bg-navy-900/50 border-b border-navy-700 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-navy-400 text-xs mb-1">
              Fecha de corte (por defecto: último movimiento en Vestra)
            </label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)}
              className="bg-navy-900 border border-navy-600 text-white rounded-lg px-3 py-1.5 text-sm" />
          </div>
          <button onClick={() => runPreview(dateFrom)} disabled={loading || importing}
            className="border border-navy-600 hover:border-champagne text-navy-200 hover:text-white rounded-lg px-3.5 py-1.5 text-sm transition disabled:opacity-50">
            {loading ? "Consultando…" : "Actualizar vista previa"}
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {err && (
            <div className="text-red-300 text-sm bg-red-500/10 border border-red-500/30 rounded-xl p-3">
              {err}
            </div>
          )}

          {importedRes && (
            <div className="bg-green-500/10 border border-green-500/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm text-green-300">
                ✓ Importación completada: <strong>{importedRes.total_new}</strong> movimiento
                {importedRes.total_new !== 1 ? "s" : ""} añadido{importedRes.total_new !== 1 ? "s" : ""} a{" "}
                <strong>Por categorizar</strong> ({importedRes.total_skipped} omitidos).
              </div>
              {importedRes.total_new > 0 && (
                <Link to="/pending" onClick={onClose}
                  className="bg-champagne text-[#0a1020] font-semibold text-xs px-3.5 py-1.5 rounded-lg hover:bg-champagne-light transition">
                  Ir a Por categorizar →
                </Link>
              )}
            </div>
          )}

          {loading ? (
            <p className="text-navy-400 text-sm py-8 text-center">Consultando movimientos en el banco…</p>
          ) : result && (
            result.accounts.map((acc) => (
              <div key={acc.account_id} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-navy-900/60 border border-navy-700 rounded-xl px-4 py-3">
                  <div>
                    <p className="text-white font-medium text-sm">{acc.account_name}</p>
                    <p className="text-navy-500 text-xs font-mono">{acc.iban} · desde {acc.date_from}</p>
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs">
                    {acc.bank_balance !== null && (
                      <span className="text-navy-300">
                        Saldo banco: <strong className="text-champagne">{fmtEUR(acc.bank_balance)}</strong>
                      </span>
                    )}
                    <span className="text-green-400 font-medium">+{acc.counts.new} nuevos</span>
                    {acc.counts.duplicate_excel > 0 && (
                      <span className="text-amber-300">{acc.counts.duplicate_excel} ya en Excel</span>
                    )}
                    {acc.counts.duplicate_api > 0 && (
                      <span className="text-navy-400">{acc.counts.duplicate_api} ya sincronizados</span>
                    )}
                    {acc.counts.pending_bank > 0 && (
                      <span className="text-purple-300">{acc.counts.pending_bank} retenidos</span>
                    )}
                  </div>
                </div>

                {acc.items.length === 0 ? (
                  <p className="text-navy-400 text-xs text-center py-4">
                    Sin movimientos desde {acc.date_from}.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-navy-700 rounded-xl">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-navy-700 text-navy-400 uppercase tracking-wide">
                          <th className="text-left px-3 py-2">Estado</th>
                          <th className="text-left px-3 py-2">Fecha</th>
                          <th className="text-left px-3 py-2">Comercio / Descripción</th>
                          <th className="text-left px-3 py-2">Sugerencia</th>
                          <th className="text-right px-3 py-2">Importe</th>
                        </tr>
                      </thead>
                      <tbody>
                        {acc.items.map((it, idx) => {
                          const badge = STATUS_BADGE[it.status] || STATUS_BADGE.duplicate_api;
                          return (
                            <tr key={idx} className={`border-b border-navy-700/40 ${it.status === "new" ? "" : "opacity-60"}`}>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded border text-[10px] font-medium ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-navy-300 whitespace-nowrap">{it.op_date}</td>
                              <td className="px-3 py-2 max-w-[18rem]">
                                {it.company && <p className="text-white font-medium truncate">{it.company}</p>}
                                <p className="text-navy-400 truncate">{it.description}</p>
                              </td>
                              <td className="px-3 py-2 text-gold-400/80 whitespace-nowrap">
                                {it.suggestion ? `✦ ${it.suggestion}` : "—"}
                              </td>
                              <td className={`px-3 py-2 text-right font-semibold whitespace-nowrap ${
                                it.amount >= 0 ? "text-green-400" : "text-red-400"}`}>
                                {fmtEUR(it.amount)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="px-6 py-4 border-t border-navy-700 flex items-center justify-between gap-3">
          <button onClick={onClose}
            className="border border-navy-600 text-navy-300 hover:text-white rounded-lg px-4 py-2 text-sm transition">
            Cerrar
          </button>
          {result && !importedRes && (
            <button onClick={handleImport} disabled={importing || loading || result.total_new === 0}
              className="bg-champagne hover:bg-champagne-light text-[#0a1020] font-semibold rounded-lg px-5 py-2 text-sm transition disabled:opacity-40">
              {importing
                ? "Importando…"
                : result.total_new > 0
                  ? `Importar ${result.total_new} nuevo${result.total_new !== 1 ? "s" : ""} a Por categorizar`
                  : "Nada nuevo que importar"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main Page ────────────────────────────────────────────────────────────────
export default function Accounts() {
  const [accounts, setAccounts] = useState([]);
  const [banking, setBanking] = useState({ configured: false, connections: [] });
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null);             // null | "new" | account object
  const [connectModal, setConnectModal] = useState(null); // null | { bank: "ING" }
  const [previewConn, setPreviewConn] = useState(null);
  const [syncingId, setSyncingId] = useState(null);
  const [banner, setBanner] = useState(null);
  const { setPendingCount } = useFinanceStore();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [accRes, bankRes] = await Promise.all([
        financeApi.getAccounts(),
        financeApi.getBankingStatus().catch(() => ({ data: { data: { configured: false, connections: [] } } })),
      ]);
      setAccounts(accRes.data.data);
      setBanking(bankRes.data.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleDelete = async (id) => {
    if (!confirm("¿Eliminar esta cuenta?")) return;
    await financeApi.deleteAccount(id);
    load();
  };

  const handleQuickSync = async (conn) => {
    setSyncingId(conn.id);
    setBanner(null);
    try {
      const r = await financeApi.syncBankConnection(conn.id, { dry_run: false });
      const d = r.data.data;
      setPendingCount(d.pending_total);
      setBanner({
        ok: true,
        text: `${conn.institution_name}: +${d.total_new} movimiento${d.total_new !== 1 ? "s" : ""} nuevos (${d.total_skipped} omitidos).`,
        hasNew: d.total_new > 0,
      });
      load();
    } catch (e) {
      setBanner({
        ok: false,
        text: e.response?.data?.error?.message || "Error sincronizando el banco",
      });
    } finally {
      setSyncingId(null);
    }
  };

  const handleDisconnect = async (conn) => {
    if (!confirm(`¿Desvincular ${conn.institution_name}? Tus cuentas y movimientos se mantienen intactos.`)) return;
    await financeApi.deleteBankConnection(conn.id);
    load();
  };

  const totalBalance = accounts.reduce((s, a) => s + a.balance, 0);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-semibold">Cuentas</h1>
          <p className="text-navy-400 text-sm mt-0.5">
            Saldo total:{" "}
            <span className="text-champagne font-semibold">
              {fmtEUR(totalBalance)}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {banking.configured && (
            <button onClick={() => setConnectModal({ bank: "ING" })}
              className="border border-champagne/50 text-champagne hover:bg-champagne/10 font-medium rounded-lg px-4 py-2 text-sm transition">
              🔗 Conectar banco
            </button>
          )}
          <button onClick={() => setModal("new")}
            className="bg-champagne hover:bg-champagne-light text-[#0a1020] font-semibold rounded-lg px-4 py-2 text-sm transition">
            + Nueva cuenta
          </button>
        </div>
      </div>

      {banner && (
        <div className={`mb-5 rounded-xl px-4 py-3 text-sm border flex flex-wrap items-center justify-between gap-3 ${
          banner.ok
            ? "bg-green-500/10 border-green-500/30 text-green-300"
            : "bg-red-500/10 border-red-500/30 text-red-300"}`}>
          <span>{banner.ok ? "✓ " : "✕ "}{banner.text}</span>
          {banner.hasNew && (
            <Link to="/pending" className="text-xs font-semibold text-champagne hover:underline">
              Ir a Por categorizar →
            </Link>
          )}
        </div>
      )}

      {/* Conexiones bancarias automáticas (Open Banking PSD2) */}
      {banking.configured && banking.connections.length > 0 && (
        <div className="mb-6 space-y-3">
          <h2 className="text-xs uppercase tracking-wider text-navy-400 font-semibold">
            Sincronización automática (Open Banking)
          </h2>
          {banking.connections.map((conn) => {
            const expired = conn.status !== "active";
            const soon = !expired && conn.days_left !== null && conn.days_left <= 15;
            return (
              <div key={conn.id}
                className="bg-navy-800 border border-navy-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="font-semibold text-white">🏦 {conn.institution_name}</span>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${
                      expired
                        ? "bg-red-500/15 text-red-300 border-red-500/30"
                        : soon
                          ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                          : "bg-green-500/15 text-green-300 border-green-500/30"}`}>
                      {expired
                        ? "Consentimiento caducado"
                        : conn.days_left !== null
                          ? `Activa · ${conn.days_left} días restantes`
                          : "Activa"}
                    </span>
                  </div>
                  <p className="text-navy-400 text-xs">
                    {conn.accounts.map((a) => `${a.name} (corte ${a.default_date_from})`).join(" · ") || "Sin cuentas vinculadas"}
                    {conn.last_sync_at && (
                      <span className="text-navy-500">
                        {" "}· Última sync: {new Date(conn.last_sync_at).toLocaleString("es-ES")}
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => setPreviewConn(conn)} disabled={expired}
                    className="text-xs border border-champagne/50 text-champagne hover:bg-champagne/10 rounded-lg px-3 py-1.5 transition disabled:opacity-40">
                    Vista previa
                  </button>
                  <button onClick={() => handleQuickSync(conn)} disabled={expired || syncingId === conn.id}
                    className="text-xs bg-champagne hover:bg-champagne-light text-[#0a1020] font-semibold rounded-lg px-3 py-1.5 transition disabled:opacity-40">
                    {syncingId === conn.id ? "Sincronizando…" : "Sincronizar"}
                  </button>
                  <button onClick={() => setConnectModal({ bank: (conn.institution_id || "ING").split("|")[0] })}
                    className="text-xs border border-navy-600 text-navy-300 hover:text-white rounded-lg px-3 py-1.5 transition">
                    Renovar
                  </button>
                  <button onClick={() => handleDisconnect(conn)}
                    className="text-xs border border-red-800/70 text-red-400 hover:text-red-300 rounded-lg px-2.5 py-1.5 transition">
                    Desvincular
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {loading ? (
        <p className="text-navy-400">Cargando…</p>
      ) : accounts.length === 0 ? (
        <div className="text-center py-16 text-navy-500">
          <p className="text-4xl mb-3">🏦</p>
          <p>Sin cuentas todavía. Crea una o importa un Excel.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((a) => (
            <div key={a.id} className="bg-navy-800 border border-navy-700 rounded-xl p-5 flex flex-col gap-3">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-white">{a.name}</p>
                    {a.external_uid && (
                      <span title="Sincronizada por Open Banking"
                        className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/15 text-green-300 border border-green-500/30">
                        PSD2
                      </span>
                    )}
                  </div>
                  <p className="text-navy-400 text-xs mt-0.5">
                    {ACCOUNT_TYPES.find(t => t.value === a.type)?.label || a.type}
                  </p>
                </div>
                <span className={`text-lg font-bold ${a.balance >= 0 ? "text-green-400" : "text-red-400"}`}>
                  {fmtEUR(a.balance)}
                </span>
              </div>
              {a.iban && (
                <p className="text-navy-500 text-xs font-mono">{a.iban}</p>
              )}
              <div className="flex gap-2 pt-1">
                <button onClick={() => setModal(a)}
                  className="flex-1 text-xs border border-navy-600 text-navy-300 hover:text-white rounded-lg py-1.5 transition">
                  Editar
                </button>
                <button onClick={() => handleDelete(a.id)}
                  className="flex-1 text-xs border border-red-800 text-red-400 hover:text-red-300 rounded-lg py-1.5 transition">
                  Eliminar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modal && (
        <AccountModal
          account={modal === "new" ? null : modal}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}

      {connectModal && (
        <ConnectBankModal
          initialBank={connectModal.bank}
          onClose={() => setConnectModal(null)}
          onConnected={(res) => {
            setConnectModal(null);
            load();
            if (res?.connection) setPreviewConn(res.connection);
          }}
        />
      )}

      {previewConn && (
        <SyncPreviewModal
          connection={previewConn}
          onClose={() => setPreviewConn(null)}
          onSynced={(d) => {
            setPendingCount(d.pending_total);
            load();
          }}
        />
      )}
    </div>
  );
}
