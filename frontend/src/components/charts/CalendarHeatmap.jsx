import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import useThemeStore from "../../store/themeStore";

const fmt = (n) =>
  Number(n || 0).toLocaleString("es-ES", { maximumFractionDigits: 0 }) + " €";

const DOW = ["L", "M", "X", "J", "V", "S", "D"];
const MONTH_LABELS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun",
                      "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

/**
 * Color por RANGO de gasto absoluto (no relativo al máximo del año), así un día
 * de 600 € se ve igual de rojo en cualquier año:
 *   0-150 €  → dorado Vestra · 150-500 € → marrones · >500 € → rojos intensos
 * Dentro de cada banda hay un degradado para dar granularidad.
 * Cada tema tiene su rampa: en oscuro el gasto alto va hacia el brillo; en claro,
 * hacia el tono profundo (en ambos casos, más gasto = más contraste con el fondo).
 */
export const BANDS = [
  { max: 150,       label: "0-150 €" },
  { max: 500,       label: "150-500 €" },
  { max: 1500,      label: "500-1500 €" },
  { max: Infinity,  label: "> 1500 €", cap: 3000, alert: true },
];

// Tonos bien separados en el círculo cromático (verde → amarillo → naranja → rojo)
// para que cada banda se distinga de un vistazo, no solo por intensidad.
const RAMPS = {
  dark: [
    [[21, 128, 61], [34, 197, 94], [74, 222, 128]],      // verdes
    [[161, 98, 7], [234, 179, 8], [250, 204, 21]],       // amarillos
    [[154, 52, 18], [249, 115, 22], [251, 146, 60]],     // naranjas
    [[185, 28, 28], [239, 68, 68], [248, 113, 113]],     // rojos
  ],
  light: [
    [[134, 239, 172], [34, 197, 94], [21, 128, 61]],     // verdes
    [[250, 204, 21], [217, 160, 8], [161, 98, 7]],       // amarillos
    [[251, 146, 60], [234, 88, 12], [154, 52, 18]],      // naranjas
    [[248, 113, 113], [220, 38, 38], [153, 27, 27]],     // rojos
  ],
};

export function colorFor(amount, isLight = false) {
  const ramp = RAMPS[isLight ? "light" : "dark"];
  let i = BANDS.findIndex((b) => amount <= b.max);
  if (i < 0) i = BANDS.length - 1;
  const from = i === 0 ? 0 : BANDS[i - 1].max;
  const to = BANDS[i].cap || BANDS[i].max;
  const t = Math.max(0, Math.min((amount - from) / (to - from), 1));
  const stops = ramp[i];
  const seg = t * (stops.length - 1);
  const s = Math.min(Math.floor(seg), stops.length - 2);
  const f = seg - s;
  const c = stops[s].map((v, k) => Math.round(v + (stops[s + 1][k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

// Días excepcionales (última banda): laten para que salten a la vista
export const isAlert = (amount) => amount > BANDS[BANDS.length - 2].max;

// Pulso suave en vez de parpadeo duro (menos molesto en un panel que se mira a diario);
// se anula si el sistema pide menos movimiento, dejando un halo fijo.
const PULSE_CSS = `
@keyframes vestraHeatPulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(239,68,68,.55); }
  50%      { box-shadow: 0 0 7px 2px rgba(239,68,68,.95); }
}
.vestra-heat-alert { animation: vestraHeatPulse 1.8s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .vestra-heat-alert { animation: none; box-shadow: 0 0 5px 1px rgba(239,68,68,.8); }
}`;

// Muestras para la leyenda (centro de cada banda)
export const BAND_SAMPLES = (isLight) =>
  BANDS.map((b, i) => ({
    label: b.label,
    alert: !!b.alert,
    colors: [0.15, 0.5, 0.9].map((t) => {
      const from = i === 0 ? 0 : BANDS[i - 1].max;
      const to = b.cap || b.max;
      return colorFor(from + (to - from) * t, isLight);
    }),
  }));

// Contorno tenue para días sin gasto y días aún por venir
const EMPTY_CELL = "inset 0 0 0 1px rgba(127,148,188,.15)";

const iso = (y, m, d) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/**
 * Mapa de calor como 12 mini-calendarios: cada mes es un bloque propio con sus
 * semanas L-D, así situarse es inmediato (a diferencia de la tira continua de
 * semanas, donde un mes empieza a mitad de columna).
 */
export default function CalendarHeatmap({ data, year }) {
  const [hover, setHover] = useState(null);
  const navigate = useNavigate();
  const mode = useThemeStore((s) => s.mode);
  const isLight = mode === "light"
    || (mode === "system" && !window.matchMedia("(prefers-color-scheme: dark)").matches);

  const byDate = useMemo(() => {
    const m = {};
    (data || []).forEach((d) => { m[d.date] = d.amount; });
    return m;
  }, [data]);

  // Por mes: matriz de semanas (filas) × 7 días, con huecos al principio/final
  const months = useMemo(() => Array.from({ length: 12 }, (_, m) => {
    const first = new Date(year, m, 1);
    const daysInMonth = new Date(year, m + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7;     // 0 = lunes
    const cells = [
      ...Array(lead).fill(null),
      ...Array.from({ length: daysInMonth }, (_, i) => {
        const d = i + 1;
        const key = iso(year, m, d);
        return { iso: key, day: d, amount: byDate[key] || 0 };
      }),
    ];
    while (cells.length % 7) cells.push(null);
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return { month: m, weeks, total: cells.reduce((s, c) => s + (c?.amount || 0), 0) };
  }), [byDate, year]);

  const now = new Date();
  const curMonth = now.getFullYear() === year ? now.getMonth() : -1;
  const todayIso = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const cell = 11, gap = 2;

  // Pulsar un día → sus movimientos en Transacciones (el heatmap es gasto, T02)
  const goToDay = (day) => {
    const p = new URLSearchParams({ type_id: "T02", date_from: day, date_to: day });
    navigate(`/transactions?${p.toString()}`);
  };

  return (
    <div className="relative">
      <style>{PULSE_CSS}</style>
      <div className="grid grid-cols-3 sm:grid-cols-4 xl:grid-cols-3 2xl:grid-cols-4 gap-x-4 gap-y-3">
        {months.map((mo) => (
          <div key={mo.month}>
            <div className="flex items-baseline justify-between mb-1">
              <span className={`text-[10px] font-medium ${mo.month === curMonth ? "text-champagne" : "text-navy-400"}`}>
                {MONTH_LABELS[mo.month]}
              </span>
              {mo.total > 0 && (
                <span className="text-[9px] text-navy-600">{Math.round(mo.total / 1000) >= 1
                  ? `${Math.round(mo.total / 100) / 10}k` : Math.round(mo.total)}</span>
              )}
            </div>
            {/* cabecera L M X J V S D */}
            <div className="flex" style={{ gap }}>
              {DOW.map((d, i) => (
                <div key={i} style={{ width: cell }}
                  className="text-[8px] text-navy-600 text-center leading-none mb-[2px]">{d}</div>
              ))}
            </div>
            {/* semanas */}
            <div className="flex flex-col" style={{ gap }}>
              {mo.weeks.map((w, wi) => (
                <div key={wi} className="flex" style={{ gap }}>
                  {w.map((c, di) => {
                    // Sin gasto y días futuros comparten aspecto: casilla vacía con contorno
                    const empty = !c || !c.amount || c.iso > todayIso;
                    const alert = !empty && isAlert(c.amount);
                    const clickable = c && c.amount > 0;
                    return (
                      <div key={di}
                        style={{
                          width: cell, height: cell, borderRadius: 2,
                          backgroundColor: empty ? "transparent" : colorFor(c.amount, isLight),
                          border: c && c.iso === todayIso ? "1px solid #d4af6e" : undefined,
                          boxShadow: c && empty && c.iso !== todayIso ? EMPTY_CELL : undefined,
                        }}
                        onMouseEnter={() => clickable && setHover(c)}
                        onMouseLeave={() => setHover(null)}
                        onClick={() => clickable && goToDay(c.iso)}
                        title={clickable ? `${fmt(c.amount)} · ${c.iso}` : undefined}
                        className={`transition-transform hover:scale-125${
                          clickable ? " cursor-pointer" : " cursor-default"}${alert ? " vestra-heat-alert" : ""}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {hover && (
        <div className="absolute -top-1 right-0 bg-navy-950 border border-navy-600 rounded-lg px-3 py-1.5 text-xs shadow-xl pointer-events-none z-10 flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0"
            style={{ background: colorFor(hover.amount, isLight) }} />
          {/* El importe se pinta del color de su celda, con la rampa del tema
              activo (el fondo del tooltip también cambia con el tema) */}
          <span className="font-semibold" style={{ color: colorFor(hover.amount, isLight) }}>
            {fmt(hover.amount)}
          </span>
          <span className="text-navy-400">{hover.iso}</span>
          {isAlert(hover.amount) && <span className="text-red-400/70">· día de récord</span>}
        </div>
      )}
    </div>
  );
}
