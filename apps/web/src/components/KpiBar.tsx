import type { GameView } from '@game/domain';
import { CalendarDays, Store, Wallet } from 'lucide-react';
import { formatMoney } from '../lib/format.ts';
import { useReport } from '../lib/queries.ts';
import { useSetStore } from '../lib/store-context.tsx';
import { DayControls } from './DayControls.tsx';
import { cx } from './ui.tsx';

/**
 * The always-visible header: the store's cash and the owner's wallet are deliberately
 * separate tiles in different colours — the owner's money is never part of the store's results.
 */
export function KpiBar({ game, storeId }: { game: GameView; storeId: number }) {
  const store = game.stores.find((s) => s.id === storeId) ?? game.stores[0];
  const today = useReport({ storeId, dayFrom: game.day, dayTo: game.day });
  const pnl = today.data?.pnl;
  const setStore = useSetStore();

  return (
    <header className="z-20 border-b border-line bg-paper/90 backdrop-blur lg:sticky lg:top-0">
      <div className="mx-auto flex max-w-7xl flex-wrap items-stretch gap-2 px-3 py-2 sm:gap-3 sm:px-6 sm:py-3">
        <div className="flex min-w-0 basis-full items-center gap-2 sm:basis-auto sm:pr-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-terra text-white">
            <Store className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            {game.stores.length > 1 ? (
              <select
                value={store?.id}
                onChange={(e) => setStore(Number(e.target.value))}
                aria-label="Точка сети"
                className="max-w-[14rem] truncate rounded-lg bg-transparent pr-1 text-sm font-bold ring-1 ring-line"
              >
                {game.stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="truncate text-sm font-bold">{store?.name}</p>
            )}
            <p className="flex items-center gap-1 text-xs text-muted">
              <CalendarDays className="size-3.5" aria-hidden />
              День {game.day} · {game.stageLabel}
              {store && game.stage === 'chain' && ` · ${store.levelLabel.toLowerCase()}`}
            </p>
          </div>
        </div>

        <Tile label="Касса магазина" value={formatMoney(store?.cash ?? 0)} tone="cash" />
        <Tile label="Кошелёк владельца" value={formatMoney(game.ownerWallet)} tone="owner" icon />
        <Tile label="Выручка за день" value={pnl ? formatMoney(pnl.revenue) : '…'} tone="plain" />
        <Tile
          label="Прибыль за день"
          value={pnl ? formatMoney(pnl.profit, { sign: true }) : '…'}
          tone={pnl && pnl.profit < 0 ? 'loss' : 'gain'}
          title="Выручка − себестоимость проданного − аренда, зарплата и доставка за сегодня"
        />
        <div className="flex basis-full items-stretch sm:ml-auto sm:basis-auto">
          <DayControls game={game} />
        </div>
      </div>
    </header>
  );
}

function Tile({
  label,
  value,
  tone,
  icon,
  title,
}: {
  label: string;
  value: string;
  tone: 'cash' | 'owner' | 'plain' | 'gain' | 'loss';
  icon?: boolean;
  title?: string;
}) {
  const tones = {
    cash: 'bg-mustard-soft ring-mustard/40',
    owner: 'bg-plum-soft ring-plum/30 text-plum',
    plain: 'bg-card ring-line',
    gain: 'bg-card ring-line text-bottle',
    loss: 'bg-card ring-line text-loss',
  };
  return (
    <div
      role="group"
      aria-label={label}
      title={title}
      className={cx(
        'min-w-[7.5rem] flex-1 rounded-xl px-3 py-1.5 ring-1 sm:flex-none',
        tones[tone],
      )}
    >
      <p className="flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap text-ink-2 uppercase sm:text-[11px] sm:tracking-wide">
        {icon && <Wallet className="size-3" aria-hidden />}
        {label}
      </p>
      <p className="num font-display text-base font-semibold sm:text-lg" aria-live="polite">
        {value}
      </p>
    </div>
  );
}
