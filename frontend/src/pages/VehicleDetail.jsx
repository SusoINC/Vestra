import { useEffect, useState, useCallback } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from "recharts";
import vehicleApi from "../api/vehicle";
import { fmtEUR } from "../utils/format";

const num = (n, d = 2) =>
  n == null ? "—" : Number(n).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
const today = () => new Date().toISOString().slice(0, 10);
const blankFuel = () => ({ log_date: today(), station: "", liters: "", total_cost: "", odometer_km: "" });

export default function VehicleDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(blankFuel());
  const [saving, setSaving] = useState(false);
  const [editId, setEditId] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editVeh, setEditVeh] = useState(null);
  const [valAmount, setValAmount] = useState("");
  const [valDate, setValDate] = useState(today());
  const [showValForm, setShowValForm] = useState(false);
  const [estimate, setEstimate] = useState(null);   // propuesta de comparables (sin guardar)
  const [estimating, setEstimating] = useState(false);
  const [estError, setEstError] = useState("");
  const [vTab, setVTab] = useState("fuel");

  const FUEL_TYPES = [
    ["diesel", "Diésel"], ["gasoline", "Gasolina"], ["hybrid", "Híbrido"], ["electric", "Eléctrico"],
  ];

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, fRes] = await Promise.all([vehicleApi.get(id), vehicleApi.listFuel(id)]);
      setStats(sRes.data.data);
      setLogs(fRes.data.data);
    } finally {
      setLoading(false);
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const addFuel = async () => {
    if (!form.log_date || !form.total_cost) return;
    setSaving(true);
    try {
      await vehicleApi.createFuel(id, {
        log_date: form.log_date, station: form.station || null,
        liters: form.liters ? Number(form.liters) : null,
        total_cost: Number(form.total_cost),
        odometer_km: form.odometer_km ? Number(form.odometer_km) : null,
      });
      setForm(blankFuel());
      load();
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (l) => {
    setEditId(l.id);
    setEditForm({
      log_date: l.log_date, station: l.station || "",
      liters: l.liters ?? "", total_cost: l.total_cost ?? "", odometer_km: l.odometer_km ?? "",
    });
  };
  const saveEdit = async (logId) => {
    await vehicleApi.updateFuel(logId, {
      log_date: editForm.log_date, station: editForm.station || null,
      liters: editForm.liters === "" ? null : Number(editForm.liters),
      total_cost: editForm.total_cost === "" ? null : Number(editForm.total_cost),
      odometer_km: editForm.odometer_km === "" ? null : Number(editForm.odometer_km),
    });
    setEditId(null); setEditForm(null);
    load();
  };
  const removeFuel = async (l) => {
    if (!window.confirm(`¿Eliminar el repostaje del ${l.log_date}?`)) return;
    await vehicleApi.deleteFuel(l.id);
    load();
  };
  const removeVehicle = async () => {
    if (!window.confirm("¿Eliminar este vehículo y todos sus repostajes?")) return;
    await vehicleApi.remove(id);
    navigate("/vehicles");
  };
  const openEditVeh = () => {
    const v = stats.vehicle;
    setEditVeh({
      nickname: v.nickname, make: v.make || "", model: v.model || "",
      year: v.year || "", plate: v.plate || "", fuel_type: v.fuel_type || "diesel",
      purchase_price: v.purchase_price ?? "", purchase_date: v.purchase_date || "",
      market_search: v.market_search || "",
    });
  };
  const saveVeh = async () => {
    await vehicleApi.update(id, {
      ...editVeh,
      year: editVeh.year ? Number(editVeh.year) : null,
      purchase_price: editVeh.purchase_price === "" ? null : Number(editVeh.purchase_price),
      purchase_date: editVeh.purchase_date || null,
      market_search: editVeh.market_search || null,
    });
    setEditVeh(null);
    load();
  };

  // Valoraciones
  const runEstimate = async () => {
    setEstimating(true); setEstError(""); setEstimate(null);
    try {
      const r = await vehicleApi.estimateValuation(id);
      setEstimate(r.data.data);
    } catch (e) {
      setEstError(e?.response?.data?.error?.message || "No se pudieron obtener comparables");
    } finally { setEstimating(false); }
  };
  const saveEstimate = async () => {
    if (!estimate?.value) return;
    await vehicleApi.addValuation(id, {
      value: estimate.value, valuation_date: today(), source: estimate.source,
      sample_size: estimate.sample_size,
      note: `mediana de ${estimate.sample_size} anuncios${estimate.median_km ? ` · ${estimate.median_km.toLocaleString("es-ES")} km medios` : ""}`,
    });
    setEstimate(null);
    load();
  };
  const addManualVal = async () => {
    if (!valAmount) return;
    await vehicleApi.addValuation(id, { value: Number(valAmount), valuation_date: valDate, source: "manual" });
    setValAmount(""); setShowValForm(false);
    load();
  };
  const removeVal = async (valId) => {
    if (!window.confirm("¿Eliminar esta valoración?")) return;
    await vehicleApi.deleteValuation(valId);
    load();
  };

  if (loading || !stats) return <p className="text-navy-400">Cargando…</p>;
  const v = stats.vehicle;
  const k = stats.kpis;
  const val = stats.valuations || [];
  const valSeries = [
    ...(v.purchase_price != null && v.purchase_date ? [{ date: v.purchase_date, value: v.purchase_price }] : []),
    ...val.map((x) => ({ date: x.valuation_date, value: x.value })),
  ].sort((a, b) => (a.date || "").localeCompare(b.date || ""));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <Link to="/vehicles" className="text-navy-400 hover:text-white text-sm">← Vehículos</Link>
          <h1 className="text-2xl font-semibold mt-1">{v.nickname}</h1>
          <p className="text-navy-500 text-sm">
            {[v.make, v.model, v.year].filter(Boolean).join(" · ") || "—"}
            {v.plate ? <span className="font-mono ml-2">{v.plate}</span> : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={openEditVeh}
            className="text-navy-300 hover:text-white text-sm border border-navy-700 rounded-lg px-3 py-1.5">
            ✏️ Editar
          </button>
          <button onClick={removeVehicle}
            className="text-navy-500 hover:text-red-400 text-sm border border-navy-700 rounded-lg px-3 py-1.5">
            Eliminar
          </button>
        </div>
      </div>

      {editVeh && (
        <div className="bg-navy-800 border border-navy-700 rounded-xl p-5 mb-5">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <FF label="Nombre"><input value={editVeh.nickname} onChange={(e) => setEditVeh({ ...editVeh, nickname: e.target.value })} className="inp" /></FF>
            <FF label="Marca"><input value={editVeh.make} onChange={(e) => setEditVeh({ ...editVeh, make: e.target.value })} className="inp" /></FF>
            <FF label="Modelo"><input value={editVeh.model} onChange={(e) => setEditVeh({ ...editVeh, model: e.target.value })} className="inp" /></FF>
            <FF label="Matrícula"><input value={editVeh.plate} onChange={(e) => setEditVeh({ ...editVeh, plate: e.target.value })} className="inp" /></FF>
            <FF label="Año"><input type="number" value={editVeh.year} onChange={(e) => setEditVeh({ ...editVeh, year: e.target.value })} className="inp" /></FF>
            <FF label="Combustible">
              <select value={editVeh.fuel_type} onChange={(e) => setEditVeh({ ...editVeh, fuel_type: e.target.value })} className="inp">
                {FUEL_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </FF>
            <FF label="Precio de compra €"><input type="number" step="0.01" value={editVeh.purchase_price} onChange={(e) => setEditVeh({ ...editVeh, purchase_price: e.target.value })} className="inp text-right" placeholder="lo que pagaste" /></FF>
            <FF label="Fecha de compra"><input type="date" value={editVeh.purchase_date} onChange={(e) => setEditVeh({ ...editVeh, purchase_date: e.target.value })} className="inp" /></FF>
            <FF label="Búsqueda comparables"><input value={editVeh.market_search} onChange={(e) => setEditVeh({ ...editVeh, market_search: e.target.value })} className="inp" placeholder="p. ej. bmw/z4" /></FF>
          </div>
          <p className="text-navy-500 text-xs mt-2">La búsqueda usa AutoScout24 (marca/modelo). Vacío = se deriva de marca y modelo. Se filtra por tu año ±2 y combustible.</p>
          <div className="mt-3 flex justify-end gap-2">
            <button onClick={() => setEditVeh(null)} className="text-navy-400 hover:text-white text-sm px-3 py-2">Cancelar</button>
            <button onClick={saveVeh} className="bg-champagne text-[#0a1020] font-semibold rounded-lg px-5 py-2 text-sm hover:bg-gold-400 transition">Guardar</button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-navy-800 rounded-lg p-1 border border-navy-700 w-fit mb-5">
        {[["fuel", "⛽ Combustible"], ["maint", "🔧 Mantenimiento"]].map(([k, label]) => (
          <button key={k} onClick={() => setVTab(k)}
            className={`px-4 py-1.5 rounded text-sm transition ${vTab === k
              ? "bg-navy-600 text-white font-medium" : "text-navy-400 hover:text-white"}`}>
            {label}
          </button>
        ))}
      </div>

      {vTab === "maint" ? <Maintenance vehicleId={id} fuelType={v.fuel_type} /> : <>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">
        <Kpi label="Consumo medio" value={k.avg_l100 != null ? `${num(k.avg_l100)}` : "—"} unit="l/100" big />
        <Kpi label="Coste / 100 km" value={k.eur_100km != null ? num(k.eur_100km) : "—"} unit="€" />
        <Kpi label="Precio medio" value={k.avg_price != null ? num(k.avg_price, 3) : "—"} unit="€/l" />
        <Kpi label="Gasto total" value={fmtEUR(k.total_cost)} />
        <Kpi label="Km recorridos" value={k.total_km != null ? k.total_km.toLocaleString("es-ES") : "—"} unit="km" />
        <Kpi label="Repostajes" value={k.fills} />
      </div>

      {/* Valor de mercado */}
      <div className="bg-navy-800 border border-navy-700 rounded-xl p-5 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <p className="text-navy-300 text-sm font-medium">Valor de mercado</p>
            <p className="text-navy-500 text-xs">mediana de comparables a la venta (AutoScout24) o valoración a mano</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={runEstimate} disabled={estimating}
              className="bg-champagne text-[#0a1020] font-semibold rounded-lg px-3 py-1.5 text-sm hover:bg-gold-400 transition disabled:opacity-50">
              {estimating ? "Buscando…" : "🔎 Buscar comparables"}
            </button>
            <button onClick={() => setShowValForm((s) => !s)}
              className="text-navy-300 hover:text-white text-sm border border-navy-700 rounded-lg px-3 py-1.5">＋ Manual</button>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
          <div>
            <p className="text-navy-500 text-xs">Valor estimado</p>
            <p className="text-3xl font-bold text-white">{v.market_value != null ? fmtEUR(v.market_value) : "—"}</p>
            {v.market_value_date && (
              <p className="text-navy-500 text-xs mt-0.5">{v.market_source} · {v.market_value_date}</p>
            )}
          </div>
          {v.purchase_price != null && (
            <div>
              <p className="text-navy-500 text-xs">Pagaste</p>
              <p className="text-lg font-semibold text-navy-200">{fmtEUR(v.purchase_price)}</p>
            </div>
          )}
          {v.market_gain != null && (
            <div>
              <p className="text-navy-500 text-xs">Revalorización</p>
              <p className={`text-lg font-bold ${v.market_gain >= 0 ? "text-green-400" : "text-red-400"}`}>
                {v.market_gain >= 0 ? "+" : ""}{fmtEUR(v.market_gain)} · {v.market_gain_pct >= 0 ? "+" : ""}{v.market_gain_pct}%
              </p>
            </div>
          )}
        </div>

        {estError && <p className="text-red-400 text-xs mt-3">{estError}</p>}

        {estimate && (
          <div className="mt-4 bg-navy-900 border border-champagne/40 rounded-lg p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-navy-300 text-sm">Mediana de <span className="text-white font-semibold">{estimate.sample_size}</span> anuncios comparables</p>
                <p className="text-2xl font-bold text-champagne mt-0.5">{fmtEUR(estimate.value)}</p>
                <p className="text-navy-500 text-xs mt-0.5">
                  rango {fmtEUR(estimate.price_min)}–{fmtEUR(estimate.price_max)}
                  {estimate.median_km ? ` · ${estimate.median_km.toLocaleString("es-ES")} km medios` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={saveEstimate} className="bg-champagne text-[#0a1020] font-semibold rounded-lg px-4 py-2 text-sm hover:bg-gold-400 transition">Guardar</button>
                <button onClick={() => setEstimate(null)} className="text-navy-400 hover:text-white text-sm px-2">Descartar</button>
              </div>
            </div>
            {estimate.listings?.length > 0 && (
              <div className="mt-3 space-y-1 border-t border-navy-700 pt-2">
                {estimate.listings.map((s, i) => (
                  <a key={i} href={s.url} target="_blank" rel="noopener noreferrer"
                    className="flex items-center justify-between text-xs text-navy-300 hover:text-white">
                    <span className="truncate">{s.year} · {s.title} · {s.km}</span>
                    <span className="text-navy-400 whitespace-nowrap ml-2">{fmtEUR(s.price)}</span>
                  </a>
                ))}
              </div>
            )}
            <p className="text-navy-600 text-[11px] mt-2">Estimación best-effort de anuncios públicos; ajusta la "búsqueda de comparables" del vehículo (Editar) si no cuadra.</p>
          </div>
        )}

        {showValForm && (
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <FF label="Valor €"><input type="number" step="0.01" value={valAmount} onChange={(e) => setValAmount(e.target.value)} className="inp text-right" /></FF>
            <FF label="Fecha"><input type="date" value={valDate} onChange={(e) => setValDate(e.target.value)} className="inp" /></FF>
            <button onClick={addManualVal} disabled={!valAmount} className="bg-champagne text-[#0a1020] font-semibold rounded-lg px-4 py-2 text-sm hover:bg-gold-400 transition disabled:opacity-40">Guardar</button>
          </div>
        )}

        {valSeries.length >= 2 && (
          <div className="mt-4">
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={valSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#21305a" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: "#7f94bc", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={40} tickFormatter={(d) => d.slice(0, 7)} />
                <YAxis tick={{ fill: "#7f94bc", fontSize: 10 }} axisLine={false} tickLine={false} width={50} domain={["auto", "auto"]} tickFormatter={(x) => x >= 1000 ? `${Math.round(x / 1000)}k` : x} />
                <Tooltip content={<TT unit="€" money />} />
                <Line type="monotone" dataKey="value" stroke="#d4af6e" strokeWidth={2.5} dot={{ r: 3, fill: "#d4af6e" }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {val.length > 0 && (
          <div className="mt-3 space-y-1">
            {[...val].reverse().map((x) => (
              <div key={x.id} className="flex items-center justify-between text-xs border-b border-navy-700/40 pb-1">
                <span className="text-navy-400">{x.valuation_date} · <span className="text-navy-500">{x.source}{x.sample_size ? ` (${x.sample_size})` : ""}</span></span>
                <span className="flex items-center gap-3">
                  <span className="text-navy-200 font-medium">{fmtEUR(x.value)}</span>
                  <button onClick={() => removeVal(x.id)} className="text-navy-600 hover:text-red-400">✕</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Gráficos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-5">
        <ChartCard title="Consumo (l/100 km)">
          {stats.consumption_series.length === 0 ? <Empty /> : (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={stats.consumption_series}>
                <defs><linearGradient id="cons" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                </linearGradient></defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#21305a" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: "#7f94bc", fontSize: 10 }} axisLine={false} tickLine={false}
                  minTickGap={40} tickFormatter={(d) => d.slice(0, 7)} />
                <YAxis tick={{ fill: "#7f94bc", fontSize: 10 }} axisLine={false} tickLine={false} width={35} domain={["auto", "auto"]} />
                <Tooltip content={<TT unit="l/100" />} />
                <Area type="monotone" dataKey="l100" stroke="#3b82f6" strokeWidth={2} fill="url(#cons)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard title="Precio del combustible (€/l)">
          {stats.price_series.length === 0 ? <Empty /> : (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={stats.price_series}>
                <defs><linearGradient id="price" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#d4af6e" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#d4af6e" stopOpacity={0} />
                </linearGradient></defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#21305a" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: "#7f94bc", fontSize: 10 }} axisLine={false} tickLine={false}
                  minTickGap={40} tickFormatter={(d) => d.slice(0, 7)} />
                <YAxis tick={{ fill: "#7f94bc", fontSize: 10 }} axisLine={false} tickLine={false} width={42} domain={["auto", "auto"]} />
                <Tooltip content={<TT unit="€/l" dec={3} />} />
                <Area type="monotone" dataKey="price" stroke="#d4af6e" strokeWidth={2} fill="url(#price)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      <ChartCard title="Gasto mensual en combustible" className="mb-5">
        {stats.cost_series.length === 0 ? <Empty /> : (
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={stats.cost_series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#21305a" vertical={false} />
              <XAxis dataKey="month" tick={{ fill: "#7f94bc", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={30} />
              <YAxis tick={{ fill: "#7f94bc", fontSize: 10 }} axisLine={false} tickLine={false} width={42}
                tickFormatter={(x) => `${Math.round(x)}`} />
              <Tooltip content={<TT unit="€" money />} />
              <Bar dataKey="cost" fill="#8b5cf6" radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      {/* Registrar repostaje */}
      <div className="bg-navy-800 border border-navy-700 rounded-xl p-4 mb-5">
        <p className="text-navy-300 text-sm font-medium mb-3">Registrar repostaje</p>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
          <FF label="Fecha"><input type="date" value={form.log_date} onChange={(e) => setForm({ ...form, log_date: e.target.value })} className="inp" /></FF>
          <FF label="Estación"><input value={form.station} onChange={(e) => setForm({ ...form, station: e.target.value })} className="inp" placeholder="Repsol…" /></FF>
          <FF label="Litros"><input type="number" step="0.01" value={form.liters} onChange={(e) => setForm({ ...form, liters: e.target.value })} className="inp text-right" /></FF>
          <FF label="Importe €"><input type="number" step="0.01" value={form.total_cost} onChange={(e) => setForm({ ...form, total_cost: e.target.value })} className="inp text-right" /></FF>
          <FF label="Odómetro km"><input type="number" value={form.odometer_km} onChange={(e) => setForm({ ...form, odometer_km: e.target.value })} className="inp text-right" /></FF>
          <button onClick={addFuel} disabled={saving || !form.total_cost}
            className="bg-champagne text-[#0a1020] font-semibold rounded-lg px-4 py-2 text-sm hover:bg-gold-400 transition disabled:opacity-40">
            {saving ? "…" : "Añadir"}
          </button>
        </div>
      </div>

      {/* Histórico de repostajes */}
      <div className="bg-navy-800 border border-navy-700 rounded-xl overflow-hidden">
        <p className="text-navy-300 text-sm font-medium px-5 pt-4 pb-2">Repostajes ({logs.length})</p>
        <div className="overflow-x-auto max-h-[32rem] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-navy-800">
              <tr className="border-b border-navy-700 text-navy-400 text-xs uppercase tracking-wide">
                <th className="text-left px-4 py-2.5">Fecha</th>
                <th className="text-left px-3 py-2.5">Estación</th>
                <th className="text-right px-3 py-2.5">Litros</th>
                <th className="text-right px-3 py-2.5">Importe</th>
                <th className="text-right px-3 py-2.5 hidden sm:table-cell">€/l</th>
                <th className="text-right px-3 py-2.5">Odómetro</th>
                <th className="text-right px-3 py-2.5 hidden md:table-cell">km</th>
                <th className="text-right px-3 py-2.5">l/100</th>
                <th className="text-right px-3 py-2.5 w-20"></th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => editId === l.id ? (
                <tr key={l.id} className="border-b border-navy-700/40 bg-navy-900/40">
                  <td className="px-3 py-1.5"><input type="date" value={editForm.log_date} onChange={(e) => setEditForm({ ...editForm, log_date: e.target.value })} className="inp" /></td>
                  <td className="px-3 py-1.5"><input value={editForm.station} onChange={(e) => setEditForm({ ...editForm, station: e.target.value })} className="inp" /></td>
                  <td className="px-3 py-1.5"><input type="number" step="0.01" value={editForm.liters} onChange={(e) => setEditForm({ ...editForm, liters: e.target.value })} className="inp text-right" /></td>
                  <td className="px-3 py-1.5"><input type="number" step="0.01" value={editForm.total_cost} onChange={(e) => setEditForm({ ...editForm, total_cost: e.target.value })} className="inp text-right" /></td>
                  <td className="hidden sm:table-cell" />
                  <td className="px-3 py-1.5"><input type="number" value={editForm.odometer_km} onChange={(e) => setEditForm({ ...editForm, odometer_km: e.target.value })} className="inp text-right" /></td>
                  <td className="hidden md:table-cell" /><td />
                  <td className="px-3 py-1.5 text-right whitespace-nowrap">
                    <button onClick={() => saveEdit(l.id)} className="text-green-400 hover:text-green-300 px-1.5">✓</button>
                    <button onClick={() => { setEditId(null); setEditForm(null); }} className="text-navy-400 hover:text-white px-1.5">×</button>
                  </td>
                </tr>
              ) : (
                <tr key={l.id} className="border-b border-navy-700/40 hover:bg-navy-700/20">
                  <td className="px-4 py-2 text-navy-400 whitespace-nowrap">{l.log_date}</td>
                  <td className="px-3 py-2 text-white">{l.station || "—"}</td>
                  <td className="px-3 py-2 text-right text-navy-300">{num(l.liters)}</td>
                  <td className="px-3 py-2 text-right text-white">{fmtEUR(l.total_cost)}</td>
                  <td className="px-3 py-2 text-right text-navy-400 hidden sm:table-cell">{num(l.price_per_liter, 3)}</td>
                  <td className="px-3 py-2 text-right text-navy-300">{l.odometer_km != null ? l.odometer_km.toLocaleString("es-ES") : "—"}</td>
                  <td className="px-3 py-2 text-right text-navy-500 hidden md:table-cell">{l.distance != null ? l.distance.toLocaleString("es-ES") : "—"}</td>
                  <td className="px-3 py-2 text-right text-navy-300">{l.consumption_l100 != null ? num(l.consumption_l100) : "—"}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button onClick={() => startEdit(l)} title="Editar" className="text-navy-400 hover:text-champagne px-1.5">✏️</button>
                    <button onClick={() => removeFuel(l)} title="Eliminar" className="text-navy-400 hover:text-red-400 px-1.5">🗑️</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </>}

      <style>{`.inp{width:100%;background:rgb(var(--navy-900));border:1px solid rgb(var(--navy-600));border-radius:.4rem;padding:.4rem .55rem;font-size:.8rem;color:rgb(var(--c-white))}`}</style>
    </div>
  );
}

// ── Mantenimiento ────────────────────────────────────────────────────────────
const ST = {
  overdue: { label: "Vencido", cls: "text-red-400", dot: "#ef4444" },
  soon:    { label: "Próximo", cls: "text-amber-400", dot: "#eab308" },
  ok:      { label: "Al día",  cls: "text-green-400", dot: "#22c55e" },
  unknown: { label: "Sin registro", cls: "text-navy-500", dot: "#475569" },
};
const CAT_LABEL = {
  engine: "Motor", fluids: "Fluidos", brakes: "Frenos", tires: "Ruedas",
  electrical: "Eléctrico", bodywork: "Carrocería", legal: "Legal", inspection: "Inspección",
};

function Maintenance({ vehicleId, fuelType }) {
  const [st, setSt] = useState(null);
  const [types, setTypes] = useState([]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [form, setForm] = useState(null);   // {maintenance_type_id, service_date, odometer_km, cost, workshop}

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, t, r] = await Promise.all([
        vehicleApi.vehicleMaintenance(vehicleId),
        vehicleApi.maintenanceTypes(fuelType ? { fuel_type: fuelType } : {}),
        vehicleApi.listServices(vehicleId),
      ]);
      setSt(m.data.data); setTypes(t.data.data); setRecords(r.data.data);
    } finally { setLoading(false); }
  }, [vehicleId, fuelType]);
  useEffect(() => { load(); }, [load]);

  const openForm = (typeId) => setForm({
    maintenance_type_id: typeId || (types[0]?.id ?? ""),
    service_date: today(), odometer_km: st?.current_km ?? "", cost: "", workshop: "",
  });
  const save = async () => {
    if (!form?.maintenance_type_id) return;
    await vehicleApi.createService(vehicleId, {
      ...form,
      odometer_km: form.odometer_km === "" ? null : Number(form.odometer_km),
      cost: form.cost === "" ? null : Number(form.cost),
      workshop: form.workshop || null,
    });
    setForm(null); load();
  };
  const removeRec = async (r) => {
    if (!window.confirm(`¿Eliminar "${r.type_name}" del ${r.service_date}?`)) return;
    await vehicleApi.deleteService(r.id); load();
  };
  const toggleDismiss = async (it) => {
    await vehicleApi.dismissMaintenance(vehicleId, it.type_id, it.dismissed); load();
  };

  if (loading || !st) return <p className="text-navy-400">Cargando…</p>;
  const items = showAll ? st.items : st.items.filter((i) => i.status !== "unknown");
  const hidden = st.items.length - items.length;

  const when = (it) => {
    if (it.status === "unknown") return "registra el último para empezar a avisarte";
    const bits = [];
    if (it.days_left != null) bits.push(it.days_left < 0 ? `venció hace ${-it.days_left} d` : `${it.days_left} d`);
    if (it.km_left != null) bits.push(it.km_left < 0 ? `${-it.km_left} km pasado` : `${it.km_left.toLocaleString("es-ES")} km`);
    if (it.est_days_km != null && it.reason === "km")
      bits.push(it.est_days_km < 0 ? "ya tocaba" : `≈${Math.round(it.est_days_km / 30)} meses a tu ritmo`);
    return bits.join(" · ");
  };

  return (
    <div className="space-y-4">
      {/* Resumen */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="Vencidos" value={st.counts.overdue} big />
        <Kpi label="Próximos" value={st.counts.soon} />
        <Kpi label="Seguidos" value={`${st.counts.tracked}/${st.items.length}`} />
        <Kpi label="Tu ritmo" value={st.km_per_month != null ? st.km_per_month.toLocaleString("es-ES") : "—"} unit="km/mes" />
      </div>

      {/* Estado de cada mantenimiento */}
      <div className="bg-navy-800 border border-navy-700 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <p className="text-navy-300 text-sm font-medium">Estado de mantenimientos</p>
            <p className="text-navy-500 text-xs">vencimiento por km o por fecha — manda el que llegue antes</p>
          </div>
          <button onClick={() => openForm()}
            className="bg-champagne text-[#0a1020] font-semibold rounded-lg px-3 py-1.5 text-sm hover:bg-gold-400 transition">
            ＋ Registrar servicio
          </button>
        </div>

        {items.length === 0 ? (
          <p className="text-navy-500 text-sm py-6 text-center">
            Aún no sigues ningún mantenimiento. Registra el último servicio de cada tipo y Vestra calculará el próximo.
          </p>
        ) : (
          <div className="space-y-1">
            {items.map((it) => {
              const s = ST[it.status];
              return (
                <div key={it.type_id}
                  className={`flex items-center justify-between gap-2 py-1.5 border-b border-navy-700/40 ${it.dismissed ? "opacity-40" : ""}`}>
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.dot }} />
                    <span className="text-navy-100 text-sm truncate">{it.name}</span>
                    <span className="text-navy-600 text-[10px] uppercase hidden sm:inline">{CAT_LABEL[it.category] || it.category}</span>
                  </span>
                  <span className="flex items-center gap-3 shrink-0">
                    <span className="text-right">
                      <span className={`text-xs font-medium ${s.cls}`}>{s.label}</span>
                      <span className="block text-navy-500 text-[10px]">{when(it)}</span>
                    </span>
                    <button onClick={() => openForm(it.type_id)} title="Registrar este servicio"
                      className="text-navy-400 hover:text-champagne text-xs">✚</button>
                    <button onClick={() => toggleDismiss(it)} title={it.dismissed ? "Reactivar" : "Silenciar"}
                      className="text-navy-600 hover:text-white text-xs">{it.dismissed ? "↺" : "✕"}</button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {hidden > 0 && (
          <button onClick={() => setShowAll(true)} className="text-champagne hover:text-gold-300 text-xs mt-3">
            Ver {hidden} mantenimiento{hidden !== 1 ? "s" : ""} sin registro →
          </button>
        )}
        {showAll && (
          <button onClick={() => setShowAll(false)} className="text-navy-400 hover:text-white text-xs mt-3">
            Ocultar los que no sigo
          </button>
        )}
      </div>

      {/* Alta de servicio */}
      {form && (
        <div className="bg-navy-800 border border-champagne/40 rounded-xl p-5">
          <p className="text-navy-300 text-sm font-medium mb-3">Registrar servicio</p>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
            <FF label="Tipo">
              <select value={form.maintenance_type_id} className="inp"
                onChange={(e) => setForm({ ...form, maintenance_type_id: e.target.value })}>
                {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </FF>
            <FF label="Fecha"><input type="date" value={form.service_date} className="inp"
              onChange={(e) => setForm({ ...form, service_date: e.target.value })} /></FF>
            <FF label="Odómetro km"><input type="number" value={form.odometer_km} className="inp text-right"
              onChange={(e) => setForm({ ...form, odometer_km: e.target.value })} /></FF>
            <FF label="Coste €"><input type="number" step="0.01" value={form.cost} className="inp text-right"
              onChange={(e) => setForm({ ...form, cost: e.target.value })} /></FF>
            <FF label="Taller"><input value={form.workshop} className="inp"
              onChange={(e) => setForm({ ...form, workshop: e.target.value })} placeholder="opcional" /></FF>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button onClick={() => setForm(null)} className="text-navy-400 hover:text-white text-sm px-3 py-2">Cancelar</button>
            <button onClick={save} className="bg-champagne text-[#0a1020] font-semibold rounded-lg px-5 py-2 text-sm hover:bg-gold-400 transition">Guardar</button>
          </div>
        </div>
      )}

      {/* Historial */}
      <div className="bg-navy-800 border border-navy-700 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <p className="text-navy-300 text-sm font-medium">Historial de servicios</p>
          <span className="text-navy-500 text-xs">
            {records.length} · {fmtEUR(records.reduce((s, r) => s + (r.cost || 0), 0))} en total
          </span>
        </div>
        {records.length === 0 ? (
          <p className="text-navy-500 text-sm py-8 text-center">Sin servicios registrados</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-navy-700 text-navy-400 text-xs uppercase tracking-wide">
                  <th className="text-left px-4 py-2.5">Fecha</th>
                  <th className="text-left px-3 py-2.5">Mantenimiento</th>
                  <th className="text-right px-3 py-2.5">Odómetro</th>
                  <th className="text-left px-3 py-2.5 hidden md:table-cell">Taller</th>
                  <th className="text-right px-3 py-2.5">Coste</th>
                  <th className="px-3 py-2.5"></th>
                </tr>
              </thead>
              <tbody>
                {records.map((r, i) => (
                  <tr key={r.id} className={`border-b border-navy-700/50 ${i % 2 ? "bg-navy-900/20" : ""}`}>
                    <td className="px-4 py-2.5 text-navy-400 whitespace-nowrap">{r.service_date}</td>
                    <td className="px-3 py-2.5 text-white">{r.type_name}</td>
                    <td className="px-3 py-2.5 text-right text-navy-300">{r.odometer_km ? r.odometer_km.toLocaleString("es-ES") : "—"}</td>
                    <td className="px-3 py-2.5 text-navy-400 hidden md:table-cell">{r.workshop || "—"}</td>
                    <td className="px-3 py-2.5 text-right text-navy-200">{r.cost != null ? fmtEUR(r.cost) : "—"}</td>
                    <td className="px-3 py-2.5 text-right">
                      <button onClick={() => removeRec(r)} className="text-navy-500 hover:text-red-400">🗑️</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Kpi({ label, value, unit, big }) {
  return (
    <div className="bg-navy-800 border border-navy-700 rounded-xl p-4">
      <p className="text-navy-400 text-xs">{label}</p>
      <p className={`font-bold text-white mt-1 ${big ? "text-2xl" : "text-xl"}`}>
        {value}{unit && value !== "—" ? <span className="text-sm text-navy-400 font-normal ml-1">{unit}</span> : null}
      </p>
    </div>
  );
}
function ChartCard({ title, children, className = "" }) {
  return (
    <div className={`bg-navy-800 border border-navy-700 rounded-xl p-5 ${className}`}>
      <p className="text-navy-300 text-sm font-medium mb-3">{title}</p>
      {children}
    </div>
  );
}
function Empty() {
  return <p className="text-navy-500 text-sm py-12 text-center">Sin datos suficientes</p>;
}
function FF({ label, children }) {
  return <label className="block"><span className="text-navy-500 text-xs block mb-1">{label}</span>{children}</label>;
}
function TT({ active, payload, label, unit, dec = 2, money }) {
  if (!active || !payload?.length) return null;
  const v = payload[0].value;
  return (
    <div className="bg-navy-950 border border-navy-600 rounded-lg px-3 py-2 text-xs shadow-xl">
      <p className="text-navy-300">{label}</p>
      <p className="text-white font-semibold">
        {money ? fmtEUR(v) : `${num(v, dec)} ${unit}`}
      </p>
    </div>
  );
}
