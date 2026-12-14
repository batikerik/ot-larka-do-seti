import type { GameView, StockRow } from '@game/domain';
import {
  createColumnHelper,
  createSortedRowModel,
  flexRender,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type SortingState,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  PackagePlus,
  Pencil,
  Search,
  Warehouse,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ActionDialog } from '../components/ActionDialogs.tsx';
import { ProductIcon } from '../components/ProductIcon.tsx';
import { Button, Empty, ErrorBox, Money, Spinner, cx } from '../components/ui.tsx';
import { formatMoney, kopecksToInput, parseRubles } from '../lib/format.ts';
import { useCommand, useStock } from '../lib/queries.ts';
import { useStoreId } from '../lib/store-context.tsx';
import { useToast } from '../lib/toast.ts';

type StockFilter = 'all' | 'in' | 'low' | 'out';
const LOW_STOCK = 5;

// TanStack Table v9: only the features this table uses are registered.
const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});
const col = createColumnHelper<typeof features, StockRow>();
const NUMERIC = new Set(['qty', 'price', 'unitCost', 'avgCost', 'margin', 'value']);

export function StockScreen({ game }: { game: GameView }) {
  const storeId = useStoreId();
  const stock = useStock(storeId);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [buying, setBuying] = useState<number | null>(null);

  const rows = useMemo(() => {
    const list = stock.data ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((r) => {
      if (q && !r.name.toLowerCase().includes(q)) return false;
      return filter === 'in'
        ? r.qty > 0
        : filter === 'low'
          ? r.qty > 0 && r.qty <= LOW_STOCK
          : filter === 'out'
            ? r.qty === 0
            : true;
    });
  }, [stock.data, filter, search]);

  const columns = useMemo(
    () =>
      col.columns([
        col.accessor('name', {
          header: 'Товар',
          cell: (c) => (
            <span className="flex items-center gap-2 font-bold">
              <ProductIcon name={c.row.original.icon} className="size-5 shrink-0 text-ink-2" />
              {c.getValue()}
            </span>
          ),
        }),
        col.accessor('qty', {
          header: 'Остаток',
          cell: (c) => (
            <span
              className={cx(
                'font-bold',
                c.getValue() === 0 ? 'text-loss' : c.getValue() <= LOW_STOCK && 'text-terra-dark',
              )}
            >
              {c.getValue()} шт.
            </span>
          ),
        }),
        col.accessor('price', {
          header: 'Цена продажи',
          cell: (c) => <PriceCell row={c.row.original} storeId={storeId} />,
        }),
        col.accessor('unitCost', {
          header: 'Закупка',
          cell: (c) => formatMoney(c.getValue()),
        }),
        col.accessor('avgCost', {
          header: 'Ср. себестоимость',
          sortUndefined: 'last',
          cell: (c) => (c.getValue() === null ? '—' : formatMoney(c.getValue()!)),
        }),
        col.display({
          id: 'margin',
          header: 'Наценка',
          cell: (c) => {
            const r = c.row.original;
            const base = r.avgCost ?? r.unitCost;
            return `${Math.round(((r.price - base) / base) * 100)}%`;
          },
        }),
        col.accessor('value', {
          header: 'Стоимость запаса',
          cell: (c) => formatMoney(c.getValue()),
        }),
        col.display({
          id: 'actions',
          header: () => <span className="sr-only">Действия</span>,
          cell: (c) => (
            <Button
              variant="ghost"
              icon={PackagePlus}
              onClick={() => setBuying(c.row.original.productId)}
              aria-label={`Заказать «${c.row.original.name}»`}
              className="px-2"
            />
          ),
        }),
      ]),
    [storeId],
  );

  const table = useTable({
    features,
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
  });

  const visible = table.getRowModel().rows.map((r) => r.original);
  const totals = {
    qty: visible.reduce((s, r) => s + r.qty, 0),
    value: visible.reduce((s, r) => s + r.value, 0),
  };

  return (
    <section className="card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Склад и товары</h1>
          <p className="text-sm text-muted">
            Остатки, цены и себестоимость. Цену продажи можно изменить — она действует на будущие
            продажи.
          </p>
        </div>
        <Button
          variant="primary"
          icon={PackagePlus}
          onClick={() => setBuying(stock.data?.[0]?.productId ?? null)}
        >
          Заказать
        </Button>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <label className="relative min-w-48 flex-1">
          <span className="sr-only">Поиск товара</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск товара"
            className="w-full rounded-xl bg-paper py-2 pr-3 pl-9 text-sm ring-1 ring-line focus:ring-2 focus:ring-mustard focus:outline-none"
          />
        </label>
        <div role="radiogroup" aria-label="Фильтр по остатку" className="flex flex-wrap gap-1">
          {(
            [
              ['all', 'Все'],
              ['in', 'В наличии'],
              ['low', `Мало (≤ ${LOW_STOCK})`],
              ['out', 'Нет'],
            ] as const
          ).map(([f, label]) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={filter === f}
              onClick={() => setFilter(f)}
              className={cx(
                'rounded-full px-3 py-1.5 text-xs font-bold',
                filter === f ? 'bg-ink text-paper' : 'bg-paper-2 text-ink-2',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {stock.isPending ? (
        <Spinner />
      ) : stock.isError ? (
        <ErrorBox error={stock.error} onRetry={() => void stock.refetch()} />
      ) : visible.length === 0 ? (
        <Empty icon={Warehouse} title="Ничего не найдено">
          Измените поиск или фильтр.
        </Empty>
      ) : (
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[46rem] text-sm">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} className="border-b border-line text-left text-xs text-muted">
                  {hg.headers.map((h) => {
                    const num = NUMERIC.has(h.column.id);
                    const sorted = h.column.getIsSorted();
                    return (
                      <th
                        key={h.id}
                        scope="col"
                        aria-sort={
                          sorted === 'asc'
                            ? 'ascending'
                            : sorted === 'desc'
                              ? 'descending'
                              : undefined
                        }
                        className={cx('px-3 py-2 font-bold', num && 'text-right')}
                      >
                        {h.column.getCanSort() ? (
                          <button
                            type="button"
                            onClick={h.column.getToggleSortingHandler()}
                            className={cx(
                              'inline-flex items-center gap-1 hover:text-ink',
                              num && 'flex-row-reverse',
                            )}
                          >
                            {flexRender(h.column.columnDef.header, h.getContext())}
                            {sorted === 'asc' ? (
                              <ArrowUp className="size-3" aria-hidden />
                            ) : sorted === 'desc' ? (
                              <ArrowDown className="size-3" aria-hidden />
                            ) : (
                              <ArrowUpDown className="size-3 opacity-40" aria-hidden />
                            )}
                          </button>
                        ) : (
                          flexRender(h.column.columnDef.header, h.getContext())
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="border-b border-line/60 hover:bg-paper/70">
                  {row.getAllCells().map((cell) => (
                    <td
                      key={cell.id}
                      className={cx(
                        'px-3 py-2',
                        NUMERIC.has(cell.column.id) && 'num text-right whitespace-nowrap',
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td className="px-3 py-2">Итого ({visible.length})</td>
                <td className="num px-3 py-2 text-right">{totals.qty} шт.</td>
                <td colSpan={4} />
                <td className="num px-3 py-2 text-right">
                  <Money value={totals.value} />
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {stock.data && (
        <ActionDialog
          kind={buying !== null ? 'purchase' : null}
          initialProductId={buying ?? undefined}
          onClose={() => setBuying(null)}
          game={game}
          storeId={storeId}
          stock={stock.data}
        />
      )}
    </section>
  );
}

function PriceCell({ row, storeId }: { row: StockRow; storeId: number }) {
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const command = useCommand();
  const toast = useToast();
  const value = parseRubles(input);

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setInput(kopecksToInput(row.price));
          setEditing(true);
        }}
        className="group inline-flex items-center gap-1 rounded-lg px-1 font-bold hover:bg-mustard-soft"
        aria-label={`Цена «${row.name}»: ${formatMoney(row.price)}. Изменить`}
      >
        {formatMoney(row.price)}
        <Pencil className="size-3 opacity-40 group-hover:opacity-100" aria-hidden />
      </button>
    );
  }
  return (
    <form
      className="inline-flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (value === null || value === row.price) return setEditing(false);
        command.mutate(
          { type: 'price_change', storeId, productId: row.productId, price: value },
          {
            onSuccess: () => {
              toast({ message: `Новая цена «${row.name}»: ${formatMoney(value)}` });
              setEditing(false);
            },
            onError: (err) => toast({ tone: 'error', message: err.message }),
          },
        );
      }}
    >
      <input
        autoFocus
        aria-label={`Новая цена «${row.name}», ₽`}
        inputMode="decimal"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
        className={cx(
          'num w-20 rounded-lg bg-paper px-2 py-1 text-right ring-1',
          value === null ? 'ring-loss' : 'ring-line',
        )}
      />
      <button
        type="submit"
        aria-label="Сохранить цену"
        className="rounded-lg p-1 text-bottle hover:bg-bottle-soft"
        disabled={command.isPending}
      >
        <Check className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        aria-label="Отменить"
        onClick={() => setEditing(false)}
        className="rounded-lg p-1 text-muted hover:bg-paper-2"
      >
        <X className="size-4" aria-hidden />
      </button>
    </form>
  );
}
