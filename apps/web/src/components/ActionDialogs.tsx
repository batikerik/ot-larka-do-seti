import type { GameView, StockRow } from '@game/domain';
import {
  ArrowRightLeft,
  HandCoins,
  Minus,
  PackagePlus,
  PiggyBank,
  Plus,
  ShoppingBasket,
} from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { ApiError } from '../lib/api.ts';
import { formatMoney, kopecksToInput, parseRubles } from '../lib/format.ts';
import { useCommand } from '../lib/queries.ts';
import { useToast } from '../lib/toast.ts';
import { Modal } from './Modal.tsx';
import { ProductIcon } from './ProductIcon.tsx';
import { Button, cx } from './ui.tsx';

/** `deposit` opens the owner-money dialog on the deposit tab (e.g. to cover tomorrow's rent). */
export type ActionKind = 'purchase' | 'sale' | 'money' | 'deposit' | 'transfer';

/**
 * Player actions. Each dialog previews the result (money and stock after) before sending; the
 * server re-checks every rule and its refusal message is shown right in the dialog.
 */
export function ActionDialog({
  kind,
  onClose,
  game,
  storeId,
  stock,
  initialProductId,
  initialAmount,
}: {
  kind: ActionKind | null;
  onClose: () => void;
  game: GameView;
  storeId: number;
  stock: StockRow[];
  initialProductId?: number;
  /** Prefilled amount for the owner-money dialog, kopecks. */
  initialAmount?: number;
}) {
  const titles: Record<ActionKind, string> = {
    purchase: 'Заказать у поставщика',
    sale: 'Продать товар',
    money: 'Деньги владельца',
    deposit: 'Деньги владельца',
    transfer: 'Переместить в другую точку',
  };
  const title = kind ? titles[kind] : '';
  return (
    <Modal open={kind !== null} onClose={onClose} title={title}>
      {kind === 'purchase' && (
        <PurchaseForm
          game={game}
          storeId={storeId}
          stock={stock}
          initialProductId={initialProductId}
          onDone={onClose}
        />
      )}
      {kind === 'sale' && (
        <SaleForm
          storeId={storeId}
          stock={stock}
          initialProductId={initialProductId}
          onDone={onClose}
        />
      )}
      {kind === 'transfer' && (
        <TransferForm game={game} storeId={storeId} stock={stock} onDone={onClose} />
      )}
      {(kind === 'money' || kind === 'deposit') && (
        <MoneyForm
          game={game}
          storeId={storeId}
          initialMode={kind === 'deposit' ? 'deposit' : 'withdrawal'}
          initialAmount={initialAmount}
          onDone={onClose}
        />
      )}
    </Modal>
  );
}

function PurchaseForm({
  game,
  storeId,
  stock,
  initialProductId,
  onDone,
}: {
  game: GameView;
  storeId: number;
  stock: StockRow[];
  initialProductId?: number;
  onDone: () => void;
}) {
  const store = game.stores.find((s) => s.id === storeId)!;
  const [productId, setProductId] = useState(initialProductId ?? stock[0]?.productId ?? 0);
  const [qty, setQty] = useState(20);
  const command = useCommand();
  const toast = useToast();
  const item = stock.find((s) => s.productId === productId);
  const free = store.capacity - store.unitsOnHand;
  const goods = (item?.unitCost ?? 0) * qty;
  const total = goods + game.deliveryFee;
  const cashAfter = store.cash - total;
  const maxQty = item
    ? Math.max(0, Math.min(free, Math.floor((store.cash - game.deliveryFee) / item.unitCost)))
    : 0;

  const submit = (q = qty) =>
    command.mutate(
      { type: 'purchase', storeId, items: [{ productId, qty: q }] },
      {
        onSuccess: () => {
          toast({
            message: `Поставка принята: ${item?.name} × ${q}. Касса −${formatMoney(q * (item?.unitCost ?? 0) + game.deliveryFee)}`,
          });
          onDone();
        },
      },
    );

  const err = command.error instanceof ApiError ? command.error : null;
  const suggested = typeof err?.details.maxQty === 'number' ? err.details.maxQty : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col gap-4"
    >
      <ProductPicker
        stock={stock}
        value={productId}
        onChange={(id) => {
          setProductId(id);
          command.reset();
        }}
        detail={(s) => `${formatMoney(s.unitCost)} / шт. · на складе ${s.qty}`}
      />
      <QtyField
        value={qty}
        onChange={(q) => {
          setQty(q);
          command.reset();
        }}
        max={Math.max(1, free)}
        quick={[10, 25, 50]}
        maxLabel={maxQty > 0 ? `Макс. ${maxQty}` : undefined}
        onMax={() => setQty(Math.max(1, maxQty))}
      />
      <Summary
        rows={[
          ['Товар', `${qty} × ${formatMoney(item?.unitCost ?? 0)} = ${formatMoney(goods)}`],
          ['Доставка', formatMoney(game.deliveryFee)],
          ['Итого к оплате', formatMoney(total), true],
          ['Касса после', formatMoney(cashAfter), false, cashAfter < 0],
          ['Склад после', `${store.unitsOnHand + qty} из ${store.capacity} шт.`, false, qty > free],
        ]}
      />
      <p className="text-xs text-muted">
        Закупка сразу уменьшает кассу. В прибыль товар попадает как себестоимость только при
        продаже, а доставка — сразу как расход.
      </p>
      {err && (
        <FormError message={err.message}>
          {suggested !== null && suggested > 0 && suggested !== qty && (
            <Button
              variant="secondary"
              onClick={() => {
                setQty(suggested);
                submit(suggested);
              }}
            >
              Купить {suggested} шт.
            </Button>
          )}
        </FormError>
      )}
      <Button
        type="submit"
        variant="primary"
        icon={PackagePlus}
        loading={command.isPending}
        className="w-full"
      >
        Заказать за {formatMoney(total)}
      </Button>
    </form>
  );
}

/**
 * Goods or money from this store to another one of the chain. Goods keep their purchase cost,
 * money is not revenue: transfers never change the chain's profit.
 */
function TransferForm({
  game,
  storeId,
  stock,
  onDone,
}: {
  game: GameView;
  storeId: number;
  stock: StockRow[];
  onDone: () => void;
}) {
  const from = game.stores.find((s) => s.id === storeId)!;
  const others = game.stores.filter((s) => s.id !== storeId);
  const [toId, setToId] = useState(others[0]?.id ?? 0);
  const [mode, setMode] = useState<'goods' | 'cash'>('goods');
  const firstInStock = stock.find((s) => s.qty > 0)?.productId ?? stock[0]?.productId ?? 0;
  const [productId, setProductId] = useState(firstInStock);
  const [qty, setQty] = useState(1);
  const [cashInput, setCashInput] = useState('');
  const command = useCommand();
  const toast = useToast();
  const toSelect = useId();
  const cashId = useId();
  const to = game.stores.find((s) => s.id === toId);
  const item = stock.find((s) => s.productId === productId);
  const cash = parseRubles(cashInput);
  const toFree = to ? to.capacity - to.unitsOnHand : 0;

  if (!to) return <p className="text-sm">В сети пока одна точка.</p>;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const body =
          mode === 'goods'
            ? { items: [{ productId, qty }] }
            : cash !== null
              ? { items: [], cash }
              : null;
        if (!body) return;
        command.mutate(
          { type: 'transfer', fromStoreId: storeId, toStoreId: toId, ...body },
          {
            onSuccess: () => {
              toast({
                message:
                  mode === 'goods'
                    ? `«${item?.name}» × ${qty} перемещено в «${to.name}»`
                    : `${formatMoney(cash ?? 0)} перемещено в кассу «${to.name}»`,
              });
              onDone();
            },
          },
        );
      }}
    >
      <label htmlFor={toSelect} className="text-sm font-bold">
        Куда
        <select
          id={toSelect}
          value={toId}
          onChange={(e) => {
            setToId(Number(e.target.value));
            command.reset();
          }}
          className="mt-1 w-full rounded-xl bg-paper px-3 py-2.5 font-semibold ring-1 ring-line"
        >
          {others.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — касса {formatMoney(s.cash)}, склад {s.unitsOnHand}/{s.capacity}
            </option>
          ))}
        </select>
      </label>
      <div
        role="radiogroup"
        aria-label="Что перемещаем"
        className="grid grid-cols-2 gap-1 rounded-xl bg-paper-2 p-1"
      >
        {(
          [
            ['goods', 'Товар'],
            ['cash', 'Деньги'],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => {
              setMode(m);
              command.reset();
            }}
            className={cx(
              'rounded-lg py-2 text-sm font-bold',
              mode === m ? 'bg-card shadow' : 'text-muted',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === 'goods' ? (
        <>
          <ProductPicker
            stock={stock}
            value={productId}
            onChange={(id) => {
              setProductId(id);
              setQty(1);
              command.reset();
            }}
            detail={(s) => `в наличии ${s.qty}`}
          />
          <QtyField
            value={qty}
            onChange={(q) => {
              setQty(q);
              command.reset();
            }}
            max={Math.max(1, Math.min(item?.qty ?? 1, toFree))}
            quick={[5, 10, 20]}
          />
          <Summary
            rows={[
              [
                `Остаток в «${from.name}»`,
                `${item?.qty ?? 0} → ${(item?.qty ?? 0) - qty} шт.`,
                false,
                (item?.qty ?? 0) < qty,
              ],
              [
                `Свободно на складе «${to.name}»`,
                `${toFree} → ${toFree - qty} шт.`,
                false,
                toFree < qty,
              ],
              [
                'Себестоимость едет вместе с товаром',
                item?.avgCost ? `${formatMoney(item.avgCost)} / шт.` : '—',
              ],
            ]}
          />
        </>
      ) : (
        <>
          <label htmlFor={cashId} className="text-sm font-bold">
            Сумма, ₽
            <input
              id={cashId}
              inputMode="decimal"
              autoComplete="off"
              value={cashInput}
              onChange={(e) => {
                setCashInput(e.target.value);
                command.reset();
              }}
              className="num mt-1 w-full rounded-xl bg-paper px-4 py-3 text-xl font-bold ring-1 ring-line focus:ring-2 focus:ring-mustard focus:outline-none"
            />
          </label>
          <Summary
            rows={[
              [
                `Касса «${from.name}»`,
                `${formatMoney(from.cash)} → ${formatMoney(from.cash - (cash ?? 0))}`,
                false,
                from.cash < (cash ?? 0),
              ],
              [
                `Касса «${to.name}»`,
                `${formatMoney(to.cash)} → ${formatMoney(to.cash + (cash ?? 0))}`,
              ],
            ]}
          />
          <p className="text-xs text-muted">
            Перемещение — не выручка и не расход: прибыль сети не меняется, меняется только то, в
            какой кассе лежат деньги.
          </p>
        </>
      )}
      {command.error && <FormError message={command.error.message} />}
      <Button
        type="submit"
        variant="primary"
        icon={ArrowRightLeft}
        loading={command.isPending}
        disabled={mode === 'cash' && cash === null}
      >
        Переместить
      </Button>
    </form>
  );
}

function SaleForm({
  storeId,
  stock,
  initialProductId,
  onDone,
}: {
  storeId: number;
  stock: StockRow[];
  initialProductId?: number;
  onDone: () => void;
}) {
  const firstInStock = stock.find((s) => s.qty > 0)?.productId ?? stock[0]?.productId ?? 0;
  const [productId, setProductId] = useState(initialProductId ?? firstInStock);
  const [qty, setQty] = useState(1);
  const command = useCommand();
  const toast = useToast();
  const item = stock.find((s) => s.productId === productId);
  const revenue = (item?.price ?? 0) * qty;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        command.mutate(
          { type: 'sale', storeId, items: [{ productId, qty }] },
          {
            onSuccess: () => {
              toast({ message: `Продано: ${item?.name} × ${qty}. Касса +${formatMoney(revenue)}` });
              onDone();
            },
          },
        );
      }}
      className="flex flex-col gap-4"
    >
      <ProductPicker
        stock={stock}
        value={productId}
        onChange={(id) => {
          setProductId(id);
          setQty(1);
          command.reset();
        }}
        detail={(s) => `${formatMoney(s.price)} · в наличии ${s.qty}`}
      />
      <QtyField
        value={qty}
        onChange={(q) => {
          setQty(q);
          command.reset();
        }}
        max={Math.max(1, item?.qty ?? 1)}
        quick={[1, 2, 5]}
      />
      <Summary
        rows={[
          ['Выручка', `${qty} × ${formatMoney(item?.price ?? 0)} = ${formatMoney(revenue)}`, true],
          ['Остаток после', `${(item?.qty ?? 0) - qty} шт.`, false, (item?.qty ?? 0) < qty],
        ]}
      />
      {command.error && <FormError message={command.error.message} />}
      <Button
        type="submit"
        variant="primary"
        icon={ShoppingBasket}
        loading={command.isPending}
        className="w-full"
      >
        Продать за {formatMoney(revenue)}
      </Button>
    </form>
  );
}

function MoneyForm({
  game,
  storeId,
  initialMode,
  initialAmount,
  onDone,
}: {
  game: GameView;
  storeId: number;
  initialMode: 'withdrawal' | 'deposit';
  initialAmount?: number;
  onDone: () => void;
}) {
  const store = game.stores.find((s) => s.id === storeId)!;
  const [mode, setMode] = useState(initialMode);
  const [input, setInput] = useState(initialAmount ? kopecksToInput(initialAmount) : '');
  const command = useCommand();
  const toast = useToast();
  const inputId = useId();
  const amount = parseRubles(input);
  const source = mode === 'withdrawal' ? store.cash : game.ownerWallet;
  const sign = mode === 'withdrawal' ? -1 : 1;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (amount === null) return;
        command.mutate(
          { type: mode, storeId, amount },
          {
            onSuccess: () => {
              toast({
                message:
                  mode === 'withdrawal'
                    ? `Вы забрали ${formatMoney(amount)} из кассы в свой кошелёк`
                    : `Вы внесли ${formatMoney(amount)} в кассу`,
              });
              onDone();
            },
          },
        );
      }}
      className="flex flex-col gap-4"
    >
      <div
        role="radiogroup"
        aria-label="Действие"
        className="grid grid-cols-2 gap-1 rounded-xl bg-paper-2 p-1"
      >
        {(
          [
            ['withdrawal', 'Забрать себе'],
            ['deposit', 'Внести в кассу'],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => {
              setMode(m);
              command.reset();
            }}
            className={cx(
              'rounded-lg py-2 text-sm font-bold',
              mode === m ? 'bg-card shadow' : 'text-muted',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div>
        <label htmlFor={inputId} className="mb-1 block text-sm font-bold">
          Сумма, ₽
        </label>
        <input
          id={inputId}
          inputMode="decimal"
          autoComplete="off"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            command.reset();
          }}
          placeholder="например, 5 000"
          className="num w-full rounded-xl bg-paper px-4 py-3 text-lg font-bold ring-1 ring-line focus:ring-2 focus:ring-mustard focus:outline-none"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {[0.25, 0.5, 1].map((share) => {
            const v = Math.floor((source * share) / 100) * 100;
            return (
              <button
                key={share}
                type="button"
                disabled={v <= 0}
                onClick={() => setInput(kopecksToInput(v))}
                className="rounded-full bg-paper-2 px-3 py-1 text-xs font-bold disabled:opacity-40"
              >
                {share === 1 ? 'Всё' : `${share * 100}%`}
              </button>
            );
          })}
        </div>
      </div>
      <Summary
        rows={[
          [
            'Касса после',
            amount === null ? '—' : formatMoney(store.cash + sign * amount),
            false,
            mode === 'withdrawal' && amount !== null && amount > store.cash,
          ],
          [
            'Кошелёк владельца после',
            amount === null ? '—' : formatMoney(game.ownerWallet - sign * amount),
            false,
            mode === 'deposit' && amount !== null && amount > game.ownerWallet,
          ],
        ]}
      />
      <p className="text-xs text-muted">
        Деньги владельца хранятся отдельно от кассы и не входят в выручку, расходы и прибыль
        магазина. Внести деньги обратно можно, если кассе не хватает на заказ или аренду.
      </p>
      {input !== '' && amount === null && (
        <FormError message="Введите сумму в рублях, например 1 500 или 1 500,50." />
      )}
      {command.error && <FormError message={command.error.message} />}
      <Button
        type="submit"
        variant="plum"
        icon={mode === 'withdrawal' ? HandCoins : PiggyBank}
        loading={command.isPending}
        disabled={amount === null}
        className="w-full"
      >
        {mode === 'withdrawal' ? 'Забрать из кассы' : 'Внести в кассу'}
      </Button>
    </form>
  );
}

function ProductPicker({
  stock,
  value,
  onChange,
  detail,
}: {
  stock: StockRow[];
  value: number;
  onChange: (id: number) => void;
  detail: (s: StockRow) => string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold">Товар</legend>
      <div className="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto p-0.5">
        {stock.map((s) => (
          <label
            key={s.productId}
            className={cx(
              'flex cursor-pointer items-center gap-2 rounded-xl p-2 ring-1 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-mustard',
              value === s.productId
                ? 'bg-terra-soft ring-terra'
                : 'bg-paper ring-line hover:ring-ink-2',
            )}
          >
            <input
              type="radio"
              name="product"
              className="sr-only"
              checked={value === s.productId}
              onChange={() => onChange(s.productId)}
            />
            <ProductIcon name={s.icon} className="size-6 shrink-0" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold">{s.name}</span>
              <span className="block truncate text-[11px] text-muted">{detail(s)}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function QtyField({
  value,
  onChange,
  max,
  quick,
  maxLabel,
  onMax,
}: {
  value: number;
  onChange: (n: number) => void;
  max: number;
  quick: number[];
  maxLabel?: string;
  onMax?: () => void;
}) {
  const id = useId();
  const set = (n: number) => onChange(Math.max(1, Math.min(max, Math.round(n) || 1)));
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-bold">
        Количество, шт.
      </label>
      <div className="flex items-center gap-2">
        <Button aria-label="Меньше" onClick={() => set(value - 1)} icon={Minus} className="px-3" />
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          value={value}
          onChange={(e) => set(Number(e.target.value))}
          className="num w-24 rounded-xl bg-paper px-3 py-2 text-center text-lg font-bold ring-1 ring-line focus:ring-2 focus:ring-mustard focus:outline-none"
        />
        <Button aria-label="Больше" onClick={() => set(value + 1)} icon={Plus} className="px-3" />
        <div className="flex flex-wrap gap-1">
          {quick.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => set(q)}
              className="rounded-full bg-paper-2 px-2.5 py-1 text-xs font-bold"
            >
              {q}
            </button>
          ))}
          {maxLabel && onMax && (
            <button
              type="button"
              onClick={onMax}
              className="rounded-full bg-mustard-soft px-2.5 py-1 text-xs font-bold"
            >
              {maxLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Summary({ rows }: { rows: [string, string, boolean?, boolean?][] }) {
  return (
    <dl className="divide-y divide-line rounded-xl bg-paper px-4 py-1 text-sm">
      {rows.map(([k, v, strong, bad]) => (
        <div key={k} className="flex justify-between gap-4 py-2">
          <dt className="text-ink-2">{k}</dt>
          <dd
            className={cx(
              'num text-right',
              strong && 'font-extrabold',
              bad && 'font-bold text-loss',
            )}
          >
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function FormError({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-xl bg-loss-soft p-3 text-sm font-semibold text-loss"
    >
      <p className="flex-1">{message}</p>
      {children}
    </div>
  );
}
