import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/**
 * Small hand-made SVG chart over game days: columns, lines and reference lines on ONE y-axis,
 * with a crosshair tooltip (pointer and arrow keys). Colours were checked with the dataviz
 * palette validator against the card surface: fact #2b7fc0 and forecast #c8553d pass the
 * lightness, chroma, colour-blind and contrast checks. Reference lines are dashed in the
 * secondary text colour, never a series colour.
 */
export const CHART_COLORS = {
  fact: '#2b7fc0',
  forecast: '#c8553d',
  reference: '#7a6a58',
  grid: '#e2d5c0',
  surface: '#fffaf2',
} as const;

export interface ChartSeries {
  name: string;
  kind: 'bar' | 'line' | 'dashed';
  color: string;
  values: number[];
}

export interface ReferenceLine {
  value: number;
  label: string;
}

const M = { top: 12, right: 16, bottom: 26, left: 40 };

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(260, Math.round(entry.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function niceStep(max: number) {
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  return ([1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw) || 1;
}

export function DayChart({
  label,
  days,
  series,
  references = [],
  yDomain,
  format,
  extra,
  height = 220,
}: {
  /** Accessible name of the chart. */
  label: string;
  days: number[];
  series: ChartSeries[];
  references?: ReferenceLine[];
  /** Fixed y range; by default 0 … a nice maximum of the data. */
  yDomain?: [number, number];
  format: (v: number) => string;
  /** Extra tooltip lines for a day index. */
  extra?: (index: number) => ReactNode;
  height?: number;
}) {
  const H = height;
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const n = days.length;
  const plotW = width - M.left - M.right;
  const plotH = H - M.top - M.bottom;

  const dataMax = Math.max(
    1,
    ...series.flatMap((s) => s.values),
    ...references.map((r) => r.value),
  );
  const step = yDomain ? (yDomain[1] - yDomain[0]) / 3 : niceStep(dataMax);
  const [y0, y1] = yDomain ?? [0, Math.ceil(dataMax / step) * step];
  const ticks = Array.from({ length: Math.round((y1 - y0) / step) + 1 }, (_, i) => y0 + i * step);
  const y = (v: number) => M.top + plotH - ((v - y0) / (y1 - y0)) * plotH;
  const band = plotW / Math.max(1, n);
  const x = (i: number) => M.left + band * (i + 0.5);
  const barW = Math.max(2, Math.min(24, band - 2));
  const labelEvery = Math.ceil(n / Math.max(1, Math.floor(plotW / 36)));

  const indexAt = (clientX: number, rect: DOMRect) =>
    Math.min(n - 1, Math.max(0, Math.floor((clientX - rect.left - M.left) / band)));
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const d = e.key === 'ArrowRight' ? 1 : -1;
      setActive((a) => Math.min(n - 1, Math.max(0, (a ?? (d > 0 ? -1 : n)) + d)));
    } else if (e.key === 'Escape') setActive(null);
  };

  const line = (values: number[]) =>
    values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const bar = (i: number, v: number) => {
    const top = y(Math.max(y0, v));
    const base = y(y0);
    const h = base - top;
    const r = Math.min(4, h, barW / 2);
    const l = x(i) - barW / 2;
    return `M${l},${base}V${top + r}Q${l},${top} ${l + r},${top}H${l + barW - r}Q${l + barW},${top} ${l + barW},${top + r}V${base}Z`;
  };

  const tipLeft = active === null ? 0 : Math.min(Math.max(x(active) - 90, 0), width - 190);

  return (
    <div ref={ref} className="relative w-full">
      <svg
        width={width}
        height={H}
        role="img"
        aria-label={`${label}. Стрелки влево и вправо — значения по дням.`}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        onPointerMove={(e) =>
          setActive(indexAt(e.clientX, e.currentTarget.getBoundingClientRect()))
        }
        onPointerLeave={() => setActive(null)}
        className="block touch-pan-y select-none"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke={CHART_COLORS.grid} />
            <text
              x={M.left - 6}
              y={y(t) + 4}
              textAnchor="end"
              className="num fill-muted text-[11px]"
            >
              {format(t)}
            </text>
          </g>
        ))}
        {days.map((d, i) =>
          i % labelEvery === 0 || i === n - 1 ? (
            <text
              key={d}
              x={x(i)}
              y={H - 8}
              textAnchor="middle"
              className="num fill-muted text-[11px]"
            >
              {d}
            </text>
          ) : null,
        )}
        {series
          .filter((s) => s.kind === 'bar')
          .map((s) => (
            <g key={s.name} fill={s.color}>
              {s.values.map((v, i) => (
                <path
                  key={days[i]}
                  d={bar(i, v)}
                  opacity={active === null || active === i ? 1 : 0.55}
                />
              ))}
            </g>
          ))}
        {references.map((r) => (
          <g key={r.label}>
            <line
              x1={M.left}
              x2={width - M.right}
              y1={y(r.value)}
              y2={y(r.value)}
              stroke={CHART_COLORS.reference}
              strokeWidth={1.5}
              strokeDasharray="6 4"
            />
            <text
              x={M.left + 4}
              y={y(r.value) + 14}
              textAnchor="start"
              className="fill-ink-2 text-[11px]"
            >
              {r.label}
            </text>
          </g>
        ))}
        {series
          .filter((s) => s.kind !== 'bar' && s.values.length > 0)
          .map((s) => (
            <g key={s.name}>
              <path
                d={line(s.values)}
                fill="none"
                stroke={s.color}
                strokeWidth={s.kind === 'dashed' ? 1.5 : 2}
                strokeDasharray={s.kind === 'dashed' ? '6 4' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {s.kind === 'line' && (
                <circle
                  cx={x(n - 1)}
                  cy={y(s.values[n - 1]!)}
                  r={4}
                  fill={s.color}
                  stroke={CHART_COLORS.surface}
                  strokeWidth={2}
                />
              )}
            </g>
          ))}
        {active !== null && (
          <line
            x1={x(active)}
            x2={x(active)}
            y1={M.top}
            y2={M.top + plotH}
            stroke={CHART_COLORS.reference}
            strokeWidth={1}
            pointerEvents="none"
          />
        )}
      </svg>
      {active !== null && (
        <div
          role="status"
          className="pointer-events-none absolute top-1 z-10 w-[180px] rounded-xl bg-ink px-3 py-2 text-xs text-white shadow-lg"
          style={{ left: tipLeft }}
        >
          <p className="mb-1 text-white/70">День {days[active]}</p>
          {series.map((s) => (
            <p key={s.name} className="flex items-center gap-2">
              <svg width="14" height="4" aria-hidden className="shrink-0">
                <line
                  x1="0"
                  x2="14"
                  y1="2"
                  y2="2"
                  stroke={s.color}
                  strokeWidth={s.kind === 'bar' ? 4 : 2}
                  strokeDasharray={s.kind === 'dashed' ? '4 2' : undefined}
                />
              </svg>
              <b className="num">{format(s.values[active] ?? 0)}</b>
              <span className="text-white/70">{s.name}</span>
            </p>
          ))}
          {extra?.(active)}
        </div>
      )}
    </div>
  );
}

/** Legend that mirrors the marks: a box for columns, a stroke for lines. */
export function ChartLegend({
  series,
}: {
  series: Pick<ChartSeries, 'name' | 'kind' | 'color'>[];
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {series.map((s) => (
        <li key={s.name} className="flex items-center gap-1.5">
          {s.kind === 'bar' ? (
            <span className="size-3 rounded-sm" style={{ background: s.color }} aria-hidden />
          ) : (
            <svg width="18" height="4" aria-hidden>
              <line
                x1="0"
                x2="18"
                y1="2"
                y2="2"
                stroke={s.color}
                strokeWidth={2}
                strokeDasharray={s.kind === 'dashed' ? '5 3' : undefined}
              />
            </svg>
          )}
          {s.name}
        </li>
      ))}
    </ul>
  );
}
