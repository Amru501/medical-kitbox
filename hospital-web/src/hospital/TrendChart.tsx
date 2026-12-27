import type { TrendPoint } from "./hospitalApi";

function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Pure SVG trend chart displaying values, units, and measurement dates only.
 * Per project rules, no diagnostic labels, range bands, or clinical advice are drawn.
 */
export default function TrendChart({
  title,
  points,
}: {
  title: string;
  points: TrendPoint[];
}) {
  if (points.length === 0) {
    return (
      <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
        No recorded {title.toLowerCase()} measurements yet.
      </p>
    );
  }

  const parsed = points
    .map((p) => ({
      id: p.observation_id,
      dateLabel: p.measured_at.slice(0, 10),
      unit: p.unit,
      primary: toNumber(p.value),
      secondary: toNumber(p.value_secondary),
      rawPrimary: String(p.value),
      rawSecondary: p.value_secondary !== null && p.value_secondary !== undefined ? String(p.value_secondary) : null,
    }))
    .filter((p): p is typeof p & { primary: number } => p.primary !== null);

  if (parsed.length === 0) {
    return (
      <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
        No numeric {title.toLowerCase()} measurements available to plot.
      </p>
    );
  }

  const allValues = parsed.flatMap((p) => (p.secondary !== null ? [p.primary, p.secondary] : [p.primary]));
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const pad = rawMax === rawMin ? Math.max(1, Math.abs(rawMin) * 0.1) : (rawMax - rawMin) * 0.1;
  const minVal = rawMin - pad;
  const maxVal = rawMax + pad;
  const range = maxVal - minVal || 1;
  const unit = parsed[parsed.length - 1].unit;
  const hasSecondary = parsed.some((p) => p.secondary !== null);

  const width = 640;
  const height = 220;
  const left = 52;
  const right = 20;
  const top = 16;
  const bottom = 34;
  const plotW = width - left - right;
  const plotH = height - top - bottom;

  const xFor = (idx: number) =>
    parsed.length === 1 ? left + plotW / 2 : left + (idx / (parsed.length - 1)) * plotW;
  const yFor = (val: number) => top + plotH - ((val - minVal) / range) * plotH;

  const primaryPath = parsed
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${xFor(idx).toFixed(1)},${yFor(p.primary).toFixed(1)}`)
    .join(" ");

  const secondaryCoords = parsed
    .map((p, idx) => (p.secondary !== null ? { idx, val: p.secondary } : null))
    .filter((entry): entry is { idx: number; val: number } => entry !== null);
  const secondaryPath = secondaryCoords
    .map((pt, i) => `${i === 0 ? "M" : "L"}${xFor(pt.idx).toFixed(1)},${yFor(pt.val).toFixed(1)}`)
    .join(" ");

  const yTicks = [rawMin, (rawMin + rawMax) / 2, rawMax];

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-3">
        <svg
          role="img"
          aria-label={`${title} trend chart in ${unit}`}
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[320px]"
        >
          {yTicks.map((tick, i) => {
            const y = yFor(tick);
            return (
              <g key={i}>
                <line x1={left} y1={y} x2={width - right} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                <text x={left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#475569">
                  {Number.isInteger(tick) ? tick : tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          <line x1={left} y1={top + plotH} x2={width - right} y2={top + plotH} stroke="#94a3b8" />

          {parsed.length > 1 ? (
            <path d={primaryPath} fill="none" stroke="#0f766e" strokeWidth="2.5" />
          ) : null}
          {parsed.map((p, idx) => (
            <circle key={p.id} cx={xFor(idx)} cy={yFor(p.primary)} r="4" fill="#0f766e">
              <title>{`${p.dateLabel}: ${p.rawPrimary} ${p.unit}`}</title>
            </circle>
          ))}

          {hasSecondary && secondaryCoords.length > 1 ? (
            <path d={secondaryPath} fill="none" stroke="#475569" strokeWidth="2" strokeDasharray="5 3" />
          ) : null}
          {hasSecondary
            ? secondaryCoords.map((pt) => (
                <circle key={`sec-${parsed[pt.idx].id}`} cx={xFor(pt.idx)} cy={yFor(pt.val)} r="3.5" fill="#475569">
                  <title>{`${parsed[pt.idx].dateLabel}: ${parsed[pt.idx].rawSecondary} ${parsed[pt.idx].unit}`}</title>
                </circle>
              ))
            : null}

          <text x={left} y={height - 10} fontSize="11" fill="#475569">
            {parsed[0].dateLabel}
          </text>
          {parsed.length > 1 ? (
            <text x={width - right} y={height - 10} textAnchor="end" fontSize="11" fill="#475569">
              {parsed[parsed.length - 1].dateLabel}
            </text>
          ) : null}
          <text x={left + plotW / 2} y={height - 10} textAnchor="middle" fontSize="11" fill="#64748b">
            Unit: {unit}
          </text>
        </svg>
      </div>

      <table className="w-full border-collapse rounded-lg border border-slate-200 bg-white text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 uppercase">
            <th className="px-3 py-2">Date</th>
            <th className="px-3 py-2">Value</th>
            <th className="px-3 py-2">Unit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {parsed.map((p) => (
            <tr key={p.id}>
              <td className="px-3 py-2 text-slate-700">{p.dateLabel}</td>
              <td className="px-3 py-2 font-medium text-slate-900">
                {p.rawSecondary !== null ? `${p.rawPrimary}/${p.rawSecondary}` : p.rawPrimary}
              </td>
              <td className="px-3 py-2 text-slate-600">{p.unit}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
