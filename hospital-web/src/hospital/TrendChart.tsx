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
      <p className="rounded-2xl border border-[#e6e4df] bg-white p-6 text-sm text-[#666562]">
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
      <p className="rounded-2xl border border-[#e6e4df] bg-white p-6 text-sm text-[#666562]">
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
      <div className="overflow-x-auto rounded-2xl border border-[#e6e4df] bg-white p-4">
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
                <line x1={left} y1={y} x2={width - right} y2={y} stroke="#efede8" strokeDasharray="3 3" />
                <text x={left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#666562">
                  {Number.isInteger(tick) ? tick : tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          <line x1={left} y1={top + plotH} x2={width - right} y2={top + plotH} stroke="#d6d4ce" />

          {parsed.length > 1 ? (
            <path d={primaryPath} fill="none" stroke="#0a0a0a" strokeWidth="2" />
          ) : null}
          {parsed.map((p, idx) => (
            <circle key={p.id} cx={xFor(idx)} cy={yFor(p.primary)} r="4" fill="#0a0a0a">
              <title>{`${p.dateLabel}: ${p.rawPrimary} ${p.unit}`}</title>
            </circle>
          ))}

          {hasSecondary && secondaryCoords.length > 1 ? (
            <path d={secondaryPath} fill="none" stroke="#666562" strokeWidth="2" strokeDasharray="5 3" />
          ) : null}
          {hasSecondary
            ? secondaryCoords.map((pt) => (
                <circle key={`sec-${parsed[pt.idx].id}`} cx={xFor(pt.idx)} cy={yFor(pt.val)} r="3.5" fill="#666562">
                  <title>{`${parsed[pt.idx].dateLabel}: ${parsed[pt.idx].rawSecondary} ${parsed[pt.idx].unit}`}</title>
                </circle>
              ))
            : null}

          <text x={left} y={height - 10} fontSize="11" fill="#666562">
            {parsed[0].dateLabel}
          </text>
          {parsed.length > 1 ? (
            <text x={width - right} y={height - 10} textAnchor="end" fontSize="11" fill="#666562">
              {parsed[parsed.length - 1].dateLabel}
            </text>
          ) : null}
          <text x={left + plotW / 2} y={height - 10} textAnchor="middle" fontSize="11" fill="#666562">
            Unit: {unit}
          </text>
        </svg>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#e6e4df] bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#e6e4df] bg-[#faf9f6] font-medium text-[#666562] uppercase">
              <th className="px-4 py-2.5">Date</th>
              <th className="px-4 py-2.5">Value</th>
              <th className="px-4 py-2.5">Unit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#efede8]">
            {parsed.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-2.5 text-[#666562] tabular-nums">{p.dateLabel}</td>
                <td className="px-4 py-2.5 font-medium text-[#0a0a0a] tabular-nums">
                  {p.rawSecondary !== null ? `${p.rawPrimary}/${p.rawSecondary}` : p.rawPrimary}
                </td>
                <td className="px-4 py-2.5 text-[#666562]">{p.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
