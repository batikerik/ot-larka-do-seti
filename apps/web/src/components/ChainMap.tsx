import type { NetworkStoreRow } from '@game/domain';
import { MapPin } from 'lucide-react';
import { formatMoney } from '../lib/format.ts';
import { cx } from './ui.tsx';

/** A schematic town map with a pin per store; pin size follows revenue. */
export function ChainMap({
  rows,
  onPick,
  activeId,
}: {
  rows: NetworkStoreRow[];
  onPick: (id: number) => void;
  activeId?: number;
}) {
  const spots = [
    { x: 22, y: 62 },
    { x: 72, y: 50 },
    { x: 84, y: 94 },
    { x: 46, y: 92 },
  ];
  const max = Math.max(1, ...rows.map((r) => r.revenue));
  return (
    <div
      className="relative h-40 overflow-hidden rounded-2xl bg-[#e8dcc6] sm:h-48"
      aria-label="Карта сети"
    >
      <svg
        className="absolute inset-0 size-full"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden
      >
        <path
          d="M0 45 H100 M0 80 H100 M30 0 V100 M62 0 V100"
          stroke="#d3c3a6"
          strokeWidth="5"
          fill="none"
        />
        <path
          d="M0 45 H100 M0 80 H100 M30 0 V100 M62 0 V100"
          stroke="#f6efe3"
          strokeWidth="0.6"
          strokeDasharray="3 3"
          fill="none"
        />
        <rect x="4" y="6" width="20" height="30" rx="3" fill="#cfe0c9" />
        <rect x="68" y="50" width="28" height="22" rx="3" fill="#cfe0c9" />
      </svg>
      {rows.map((r, i) => {
        const spot = spots[i % spots.length]!;
        const size = 2.2 + (r.revenue / max) * 1.3;
        return (
          <button
            key={r.storeId}
            type="button"
            onClick={() => onPick(r.storeId)}
            className="group absolute flex -translate-x-1/2 -translate-y-full flex-col items-center"
            style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
            aria-label={`${r.name}: выручка за 7 дней ${formatMoney(r.revenue)}. Открыть точку`}
          >
            <span
              className={cx(
                'mb-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap shadow group-hover:bg-ink group-hover:text-paper',
                r.storeId === activeId ? 'bg-ink text-paper' : 'bg-card',
              )}
            >
              {r.name}
            </span>
            <MapPin
              className={cx(r.profit >= 0 ? 'text-terra-dark' : 'text-loss', 'drop-shadow')}
              style={{ width: `${size}rem`, height: `${size}rem` }}
              fill="currentColor"
              stroke="white"
              aria-hidden
            />
          </button>
        );
      })}
    </div>
  );
}
