// Minimal SVG charts: 1.5px strokes, baseline + target rule only, direct labels.

export interface Series { label: string; points: { x: number; y: number; tip?: string }[] }

export function LineChart({ series, height = 240, yMax = 100, target, xFormat, yFormat = (v) => `${v}` }: {
  series: Series[]; height?: number; yMax?: number; target?: number; xFormat: (x: number) => string; yFormat?: (v: number) => string;
}) {
  const W = 720, H = height, L = 36, R = 110, T = 12, B = 28;
  const all = series.flatMap((s) => s.points);
  if (!all.length) return null;
  let x0 = Math.min(...all.map((p) => p.x)), x1 = Math.max(...all.map((p) => p.x));
  if (x0 === x1) { x0 -= 86_400_000; x1 += 86_400_000; }
  const sx = (x: number) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const sy = (y: number) => T + (1 - y / yMax) * (H - T - B);
  const ticks = [0, yMax / 2, yMax];
  const dash = ['', '5 3', '1 3', '8 3 2 3'];
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map((s) => s.label).join(', ')}>
      {ticks.map((t) => <g key={t}><line className={t === 0 ? 'axis' : 'grid-line'} x1={L} x2={W - R} y1={sy(t)} y2={sy(t)} /><text x={L - 6} y={sy(t) + 4} textAnchor="end">{yFormat(t)}</text></g>)}
      {target !== undefined && <g><line className="target" x1={L} x2={W - R} y1={sy(target)} y2={sy(target)} /><text x={W - R + 6} y={sy(target) + 4} className="accent" style={{ fill: 'var(--accent)' }}>Target {yFormat(target)}</text></g>}
      {series.map((s, i) => {
        const pts = [...s.points].sort((a, b) => a.x - b.x);
        const d = pts.map((p, j) => `${j ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
        const last = pts[pts.length - 1];
        return (
          <g key={s.label}>
            <path className="series" d={d} style={{ strokeDasharray: dash[i % dash.length], opacity: 1 - i * 0.12 }} />
            {pts.map((p, j) => <circle key={j} className="dot" cx={sx(p.x)} cy={sy(p.y)} r={3}><title>{p.tip ?? `${s.label}: ${yFormat(p.y)}`}</title></circle>)}
            <text className="lbl" x={sx(last.x) + 8} y={sy(last.y) + 4 + i * 2}>{s.label} {yFormat(Math.round(last.y))}</text>
          </g>
        );
      })}
      <text x={L} y={H - 6}>{xFormat(x0)}</text>
      <text x={W - R} y={H - 6} textAnchor="end">{xFormat(x1)}</text>
    </svg>
  );
}

/** Horizontal bars with direct labels. */
export function HBars({ data, max, format = (v) => `${v}`, accentFirst }: {
  data: { label: string; value: number; sub?: string }[]; max?: number; format?: (v: number) => string; accentFirst?: boolean;
}) {
  const m = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="stack" style={{ ['--gap' as string]: '10px' }}>
      {data.map((d, i) => (
        <div key={d.label} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 64px', gap: 12, alignItems: 'center' }}>
          <div>
            <div className="small" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>{d.label}</span>{d.sub && <span className="muted xs">{d.sub}</span>}
            </div>
            <div style={{ height: 6, background: 'var(--rule)', marginTop: 4 }}>
              <div style={{ height: 6, width: `${(d.value / m) * 100}%`, background: accentFirst && i === 0 ? 'var(--accent)' : 'var(--ink)' }} />
            </div>
          </div>
          <div className="num right small">{format(d.value)}</div>
        </div>
      ))}
    </div>
  );
}

/** Vertical bars for daily minutes (stacked by nothing: single series). */
export function DayBars({ data, height = 140, target }: { data: { label: string; value: number; today?: boolean }[]; height?: number; target?: number }) {
  const W = 720, H = height, B = 22, T = 10;
  const max = Math.max(target ?? 0, 1, ...data.map((d) => d.value));
  const bw = (W / data.length) * 0.62;
  const sy = (v: number) => T + (1 - v / max) * (H - T - B);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Minutes studied per day">
      <line className="axis" x1={0} x2={W} y1={H - B} y2={H - B} />
      {target !== undefined && <line className="target" x1={0} x2={W} y1={sy(target)} y2={sy(target)} />}
      {data.map((d, i) => {
        const x = (i + 0.5) * (W / data.length) - bw / 2;
        return (
          <g key={i}>
            <rect className="bar" x={x} y={sy(d.value)} width={bw} height={Math.max(0, H - B - sy(d.value))} style={d.today ? { fill: 'var(--accent)' } : undefined}><title>{`${d.label}: ${d.value} min`}</title></rect>
            {data.length <= 14 && <text x={x + bw / 2} y={H - 6} textAnchor="middle">{d.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function heatStyle(v: number | null, max: number) {
  if (v === null || v <= 0 || max <= 0) return {};
  const a = 0.12 + 0.68 * Math.min(1, v / max);
  return { background: `rgba(var(--heat-rgb), ${a.toFixed(2)})`, color: a > 0.5 ? '#fff' : 'var(--ink)' };
}
