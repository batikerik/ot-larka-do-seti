import type { GameView, OperationView, StockRow } from '@game/domain';
import { Truck } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { ProductIcon } from '../components/ProductIcon.tsx';
import { cx } from '../components/ui.tsx';
import { useOperationEvents } from '../lib/events.ts';
import { formatMoney } from '../lib/format.ts';
import { CustomerFigure } from './CustomerFigure.tsx';
import type { Customer } from './useCustomers.ts';

interface Floater {
  id: number;
  text: string;
  tone: 'gain' | 'loss' | 'info';
}

let floaterId = 1;

/**
 * The shop "world": stall with shelves that empty as goods sell, walk-in customers with their
 * wishes, a delivery van on purchases and floating "+₽ / −шт." markers for every operation.
 */
export function Scene({
  game,
  storeId,
  stock,
  customers,
  onServe,
}: {
  game: GameView;
  storeId: number;
  stock: StockRow[];
  customers: Customer[];
  onServe: (c: Customer) => void;
}) {
  const store = game.stores.find((s) => s.id === storeId);
  const [cashFloaters, setCashFloaters] = useState<Floater[]>([]);
  const [qtyFloaters, setQtyFloaters] = useState<Record<number, Floater[]>>({});
  const [truckRun, setTruckRun] = useState(0);

  useOperationEvents((ops: OperationView[]) => {
    const mine = ops.filter((o) => o.storeId === storeId);
    if (mine.some((o) => o.type === 'purchase')) setTruckRun((n) => n + 1);
    const cash = mine.reduce((s, o) => s + o.cashDelta, 0);
    if (cash !== 0) {
      const f: Floater = {
        id: floaterId++,
        text: formatMoney(cash, { sign: true }),
        tone: cash > 0 ? 'gain' : 'loss',
      };
      setCashFloaters((l) => [...l, f]);
      setTimeout(() => setCashFloaters((l) => l.filter((x) => x.id !== f.id)), 1800);
    }
    for (const o of mine) {
      for (const line of o.lines) {
        if (line.qtyDelta === 0) continue;
        const f: Floater = {
          id: floaterId++,
          text: `${line.qtyDelta > 0 ? '+' : '−'}${Math.abs(line.qtyDelta)} шт.`,
          tone: line.qtyDelta > 0 ? 'gain' : 'loss',
        };
        setQtyFloaters((m) => ({ ...m, [line.productId]: [...(m[line.productId] ?? []), f] }));
        setTimeout(
          () =>
            setQtyFloaters((m) => ({
              ...m,
              [line.productId]: (m[line.productId] ?? []).filter((x) => x.id !== f.id),
            })),
          1800,
        );
      }
    }
  });

  const isShop = store?.level === 'shop';
  const slotMax = Math.max(10, Math.round((store?.capacity ?? 200) / Math.max(stock.length, 1)));
  const waiting = customers;

  return (
    <section
      aria-label="Сцена магазина"
      className="relative overflow-hidden rounded-[var(--radius-card)] shadow-[var(--shadow-card)]"
    >
      {/* sky and street */}
      <div
        className="absolute inset-0 bg-gradient-to-b from-[#f9e3c4] via-[#f6efe3] to-[#d9cbb4]"
        aria-hidden
      />
      <div
        className="absolute top-5 right-8 size-14 rounded-full bg-mustard/60 blur-[1px]"
        aria-hidden
      />
      <div className="absolute inset-x-0 bottom-0 h-16 bg-[#cdbda4]" aria-hidden>
        <div className="h-1.5 bg-[repeating-linear-gradient(90deg,#b9a88d_0_40px,transparent_40px_80px)]" />
      </div>

      <div className="relative grid gap-4 p-3 pb-6 sm:p-5 md:grid-cols-[minmax(0,1fr)_14rem]">
        {/* The stall */}
        <div className="relative">
          {isShop ? <ShopFacade /> : <StallAwning />}
          <div
            className={cx(
              'p-2 shadow-inner sm:p-3',
              isShop ? 'rounded-b-xl bg-[#3f6b5d]' : 'mx-2 -mt-1 rounded-b-xl bg-[#8a5a3c] sm:mx-3',
            )}
          >
            <p className="mb-2 truncate text-center font-display text-sm font-semibold tracking-wide text-mustard-soft sm:text-base">
              {store?.name}
            </p>
            <ul
              className={cx(
                'grid gap-1.5 sm:grid-cols-6 sm:gap-2',
                isShop ? 'grid-cols-4' : 'grid-cols-3',
              )}
              aria-label="Полки"
            >
              {stock.map((item) => (
                <ShelfSlot
                  key={item.productId}
                  item={item}
                  max={slotMax}
                  floaters={qtyFloaters[item.productId] ?? []}
                />
              ))}
            </ul>
            {/* counter */}
            <div className="relative mt-2 h-5 rounded-md bg-[#5e3b26] sm:h-6" aria-hidden>
              <AnimatePresence>
                {cashFloaters.map((f) => (
                  <FloatText
                    key={f.id}
                    floater={f}
                    className="left-1/2 -top-2 -translate-x-1/2 text-lg"
                  />
                ))}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Queue of customers */}
        <div className="flex flex-col justify-end">
          <p className="mb-1 text-xs font-bold text-ink-2">
            {waiting.length ? 'Покупатели — нажмите, чтобы обслужить' : 'Покупателей пока нет…'}
          </p>
          <div className="flex min-h-28 items-end gap-1">
            <AnimatePresence>
              {waiting.map((c) => (
                <CustomerButton key={c.id} customer={c} stock={stock} onServe={onServe} />
              ))}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {truckRun > 0 && (
          <motion.div
            key={truckRun}
            className="pointer-events-none absolute bottom-3 left-0 flex items-center gap-1 rounded-lg bg-bottle px-2 py-1 text-xs font-bold text-white"
            initial={{ x: '-120%' }}
            animate={{ x: ['-120%', '40vw', '40vw', '120vw'] }}
            transition={{ duration: 3, times: [0, 0.35, 0.65, 1], ease: 'easeInOut' }}
            onAnimationComplete={() => setTruckRun(0)}
            aria-hidden
          >
            <Truck className="size-5" /> Поставка
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function StallAwning() {
  return (
    <>
      <div
        className="h-9 rounded-t-2xl sm:h-11"
        style={{
          background:
            'repeating-linear-gradient(90deg, var(--color-terra) 0 32px, var(--color-card) 32px 64px)',
        }}
        aria-hidden
      />
      <div
        className="h-3 bg-[radial-gradient(circle_at_16px_0,var(--color-terra)_15px,transparent_16px)] bg-[length:32px_12px] bg-repeat-x"
        aria-hidden
      />
    </>
  );
}

/** A shop is a building: brick top, a lit sign and a row of windows. */
function ShopFacade() {
  return (
    <div aria-hidden>
      <div className="flex h-8 items-end justify-center rounded-t-2xl bg-[#a4553f] bg-[repeating-linear-gradient(0deg,transparent_0_9px,#8f4835_9px_10px)] sm:h-10">
        <span className="mb-1 rounded-md bg-ink px-3 py-0.5 font-display text-[11px] font-semibold tracking-[0.2em] text-mustard shadow sm:text-xs">
          МАГАЗИН
        </span>
      </div>
      <div className="grid h-4 grid-cols-6 gap-1 bg-[#a4553f] px-2 pb-1">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="rounded-sm bg-[#f9e3c4]/80" />
        ))}
      </div>
    </div>
  );
}

function ShelfSlot({ item, max, floaters }: { item: StockRow; max: number; floaters: Floater[] }) {
  const ratio = Math.min(1, item.qty / max);
  const filled = Math.ceil(ratio * 8);
  const empty = item.qty === 0;
  return (
    <li
      className={cx(
        'relative flex flex-col items-center rounded-lg bg-[#f3e3cc] px-1 pt-1.5 pb-1 text-center',
        empty && 'opacity-70',
      )}
      aria-label={`${item.name}: ${item.qty} шт., цена ${formatMoney(item.price)}`}
    >
      <ProductIcon
        name={item.icon}
        className={cx('size-6 sm:size-7', empty ? 'text-muted' : 'text-ink')}
      />
      <span className="mt-0.5 line-clamp-1 text-[10px] leading-tight font-semibold text-ink-2 sm:text-[11px]">
        {item.name}
      </span>
      <div className="mt-1 grid w-full grid-cols-8 gap-px" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => (
          <span
            key={i}
            className={cx(
              'h-1.5 rounded-sm transition-colors duration-500',
              i < filled ? (ratio < 0.2 ? 'bg-terra' : 'bg-bottle') : 'bg-[#dcc8aa]',
            )}
          />
        ))}
      </div>
      <span className={cx('num mt-0.5 text-xs font-bold', empty ? 'text-loss' : 'text-ink')}>
        {empty ? 'нет' : `${item.qty} шт.`}
      </span>
      <AnimatePresence>
        {floaters.map((f) => (
          <FloatText key={f.id} floater={f} className="top-0 left-1/2 -translate-x-1/2" />
        ))}
      </AnimatePresence>
    </li>
  );
}

function FloatText({ floater, className }: { floater: Floater; className?: string }) {
  return (
    <motion.span
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: -26 }}
      exit={{ opacity: 0, y: -40 }}
      transition={{ duration: 0.6 }}
      className={cx(
        'num pointer-events-none absolute z-10 rounded-full px-2 py-0.5 text-sm font-extrabold whitespace-nowrap shadow',
        floater.tone === 'gain'
          ? 'bg-bottle text-white'
          : floater.tone === 'loss'
            ? 'bg-loss text-white'
            : 'bg-ink text-paper',
        className,
      )}
      aria-hidden
    >
      {floater.text}
    </motion.span>
  );
}

function CustomerButton({
  customer,
  stock,
  onServe,
}: {
  customer: Customer;
  stock: StockRow[];
  onServe: (c: Customer) => void;
}) {
  const item = stock.find((s) => s.productId === customer.productId);
  const name = item?.name ?? 'товар';
  const inStock = (item?.qty ?? 0) >= customer.qty;
  const label =
    customer.mood === 'waiting'
      ? `Покупатель хочет «${name}» × ${customer.qty}. ${inStock ? 'Продать' : 'Нет в наличии'}`
      : customer.mood === 'happy'
        ? 'Покупатель доволен'
        : 'Покупатель ушёл ни с чем';
  return (
    <motion.button
      type="button"
      layout
      initial={{ x: 120, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: customer.mood === 'happy' ? -60 : 120, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 120, damping: 18 }}
      onClick={() => customer.mood === 'waiting' && onServe(customer)}
      disabled={customer.mood !== 'waiting'}
      aria-label={label}
      className="group relative flex h-28 w-[4.5rem] flex-col items-center justify-end rounded-xl p-1 hover:bg-card/60 disabled:cursor-default"
    >
      <span
        className={cx(
          'absolute top-0 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-2xl px-2 py-1 text-xs font-bold whitespace-nowrap shadow-sm',
          customer.mood === 'happy'
            ? 'bg-bottle text-white'
            : customer.mood === 'sad'
              ? 'bg-loss text-white'
              : inStock
                ? 'bg-card text-ink ring-2 ring-transparent group-hover:ring-terra'
                : 'bg-card text-loss',
        )}
      >
        {customer.mood === 'happy' ? (
          'Спасибо!'
        ) : customer.mood === 'sad' ? (
          'Эх…'
        ) : (
          <>
            {item && <ProductIcon name={item.icon} className="size-4" />}×{customer.qty}
          </>
        )}
      </span>
      <span className="h-[4.5rem]">
        <CustomerFigure look={customer.look} walking={customer.mood !== 'waiting'} />
      </span>
    </motion.button>
  );
}
