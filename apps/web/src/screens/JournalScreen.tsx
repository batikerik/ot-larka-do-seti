import {
  OPERATION_SOURCES,
  OPERATION_TYPES,
  type GameView,
  type OperationView,
} from '@game/domain';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, Download, FilterX, ScrollText, Search } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { OPERATION_ICONS, operationTitle } from '../components/Feed.tsx';
import {
  Badge,
  Button,
  buttonClass,
  Empty,
  ErrorBox,
  Money,
  Spinner,
  cx,
} from '../components/ui.tsx';
import { toQuery } from '../lib/api.ts';
import { OPERATION_LABELS, SOURCE_LABELS, formatMoney, plural, signedQty } from '../lib/format.ts';
import { useJournal, type JournalFilters } from '../lib/queries.ts';

const INITIAL: JournalFilters = { sort: 'id', order: 'desc' };

/**
 * The operations journal: server-side filtering, sorting and paging, virtualised rendering
 * (only visible rows are in the DOM), and a totals bar computed by the server over ALL rows
 * matching the filter — the number to reconcile against.
 */
export function JournalScreen({ game }: { game: GameView }) {
  const [filters, setFilters] = useState<JournalFilters>(INITIAL);
  const [searchInput, setSearchInput] = useState('');
  const search = useDeferredValue(searchInput.trim());
  const effective = useMemo(() => ({ ...filters, search: search || undefined }), [filters, search]);
  const journal = useJournal(effective);
  const rows = useMemo(() => journal.data?.pages.flatMap((p) => p.rows) ?? [], [journal.data]);
  const totals = journal.data?.pages[0]?.totals;
  const set = (patch: Partial<JournalFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const isFiltered =
    JSON.stringify(effective) !== JSON.stringify({ ...INITIAL, search: undefined });

  const toggleType = (t: string) =>
    set({
      types: filters.types?.includes(t)
        ? filters.types.filter((x) => x !== t)
        : [...(filters.types ?? []), t],
    });

  const sortBy = (sort: JournalFilters['sort']) =>
    set({ sort, order: filters.sort === sort && filters.order === 'desc' ? 'asc' : 'desc' });

  return (
    <section className="card flex flex-col p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Журнал операций</h1>
          <p className="text-sm text-muted">
            Каждая поставка, продажа, расход и вывод денег. Записи не редактируются и не удаляются.
          </p>
        </div>
        {/* A plain link: the browser downloads the file the server builds with these filters. */}
        <a
          href={`/api/operations.csv${toQuery({ ...effective, sort: undefined, order: undefined })}`}
          download
          className={buttonClass('secondary')}
          title="Все найденные операции, с теми же фильтрами, что в таблице. Открывается в Excel."
        >
          <Download className="size-4" aria-hidden />
          {isFiltered ? 'Скачать найденное (CSV)' : 'Скачать журнал (CSV)'}
        </a>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <label className="relative min-w-48 flex-[2]">
            <span className="sr-only">Поиск по операциям</span>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
              aria-hidden
            />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Товар, заметка или № операции"
              className="w-full rounded-xl bg-paper py-2 pr-3 pl-9 text-sm ring-1 ring-line focus:ring-2 focus:ring-mustard focus:outline-none"
            />
          </label>
          <Select
            label="Источник"
            value={filters.sources?.[0] ?? ''}
            onChange={(v) => set({ sources: v ? [v] : undefined })}
            options={OPERATION_SOURCES.map((s) => [s, SOURCE_LABELS[s]])}
          />
          <Select
            label="Товар"
            value={filters.productId?.toString() ?? ''}
            onChange={(v) => set({ productId: v ? Number(v) : undefined })}
            options={game.products.map((p) => [String(p.id), p.name])}
          />
          {game.stores.length > 1 && (
            <Select
              label="Точка"
              value={filters.storeId?.toString() ?? ''}
              onChange={(v) => set({ storeId: v ? Number(v) : undefined })}
              options={game.stores.map((s) => [String(s.id), s.name])}
            />
          )}
          <DayInput
            label="День с"
            value={filters.dayFrom}
            onChange={(dayFrom) => set({ dayFrom })}
            max={game.day}
          />
          <DayInput
            label="по"
            value={filters.dayTo}
            onChange={(dayTo) => set({ dayTo })}
            max={game.day}
          />
          {isFiltered && (
            <Button
              variant="ghost"
              icon={FilterX}
              onClick={() => {
                setFilters(INITIAL);
                setSearchInput('');
              }}
            >
              Сбросить
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Тип операции">
          {OPERATION_TYPES.map((t) => {
            const on = filters.types?.includes(t) ?? false;
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => toggleType(t)}
                className={cx(
                  'rounded-full px-2.5 py-1 text-xs font-bold transition',
                  on ? 'bg-ink text-paper' : 'bg-paper-2 text-ink-2 hover:bg-line',
                )}
              >
                {OPERATION_LABELS[t]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Totals over the whole filter */}
      <div
        className="my-3 grid grid-cols-2 gap-2 rounded-xl bg-mustard-soft/70 p-3 text-sm sm:grid-cols-4"
        aria-live="polite"
        aria-label="Итог по отфильтрованным операциям"
      >
        <TotalCell
          label="Найдено"
          value={
            totals
              ? `${totals.count} ${plural(totals.count, 'операция', 'операции', 'операций')}`
              : '…'
          }
        />
        <TotalCell
          label="Σ изменение кассы"
          value={totals ? formatMoney(totals.cashDelta, { sign: true }) : '…'}
        />
        <TotalCell
          label="Σ кошелёк владельца"
          value={totals ? formatMoney(totals.ownerDelta, { sign: true }) : '…'}
        />
        <TotalCell
          label="Σ изменение остатка"
          value={totals?.qtyDelta == null ? 'выберите товар' : `${signedQty(totals.qtyDelta)} шт.`}
        />
        <p className="col-span-full text-xs text-ink-2">
          Итог считает сервер по <b>всем</b> найденным записям, а не только по загруженным. Без
          фильтров «Σ изменение кассы» равно сумме касс всех точек — проверьте на экране «Сверка».
        </p>
      </div>

      {journal.isPending ? (
        <Spinner />
      ) : journal.isError ? (
        <ErrorBox error={journal.error} onRetry={() => void journal.refetch()} />
      ) : rows.length === 0 ? (
        <Empty icon={ScrollText} title="Операций не найдено">
          {isFiltered
            ? 'Измените фильтры или сбросьте их.'
            : 'Сделайте первую закупку на экране «Магазин».'}
        </Empty>
      ) : (
        <VirtualRows
          rows={rows}
          hasMore={journal.hasNextPage}
          loadMore={() => void journal.fetchNextPage()}
          loadingMore={journal.isFetchingNextPage}
          sort={filters.sort}
          order={filters.order}
          onSort={sortBy}
          stale={journal.isPlaceholderData}
        />
      )}
    </section>
  );
}

const GRID =
  'md:grid md:grid-cols-[4.5rem_3.5rem_minmax(9rem,1.1fr)_minmax(10rem,1.6fr)_7.5rem_8rem_7rem] md:gap-3';

function VirtualRows({
  rows,
  hasMore,
  loadMore,
  loadingMore,
  sort,
  order,
  onSort,
  stale,
}: {
  rows: OperationView[];
  hasMore: boolean;
  loadMore: () => void;
  loadingMore: boolean;
  sort: JournalFilters['sort'];
  order: JournalFilters['order'];
  onSort: (s: JournalFilters['sort']) => void;
  stale: boolean;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length + (hasMore ? 1 : 0),
    getScrollElement: () => parentRef.current,
    estimateSize: () => 76,
    overscan: 8,
  });
  const items = virtualizer.getVirtualItems();
  const last = items[items.length - 1];

  useEffect(() => {
    if (last && last.index >= rows.length - 1 && hasMore && !loadingMore) loadMore();
  }, [last, rows.length, hasMore, loadingMore, loadMore]);

  const SortHeader = ({ col, children }: { col: JournalFilters['sort']; children: string }) => (
    <button
      type="button"
      onClick={() => onSort(col)}
      className="inline-flex items-center gap-1 hover:text-ink"
    >
      {children}
      {sort === col &&
        (order === 'desc' ? (
          <ArrowDown className="size-3" aria-hidden />
        ) : (
          <ArrowUp className="size-3" aria-hidden />
        ))}
      <span className="sr-only">
        {sort === col ? (order === 'desc' ? ', по убыванию' : ', по возрастанию') : ', сортировать'}
      </span>
    </button>
  );

  return (
    <div
      role="table"
      aria-label="Операции"
      aria-rowcount={rows.length}
      className={cx('transition-opacity', stale && 'opacity-60')}
    >
      <div
        role="rowgroup"
        className="hidden border-b border-line px-2 pb-2 text-xs font-bold text-muted md:block"
      >
        <div role="row" className={GRID}>
          <span role="columnheader">
            <SortHeader col="id">№</SortHeader>
          </span>
          <span role="columnheader">
            <SortHeader col="day">День</SortHeader>
          </span>
          <span role="columnheader">Операция</span>
          <span role="columnheader">Товары: остаток до → после</span>
          <span role="columnheader" className="text-right">
            <SortHeader col="cashDelta">Касса Δ</SortHeader>
          </span>
          <span role="columnheader" className="text-right">
            Касса после
          </span>
          <span role="columnheader" className="text-right">
            Владелец Δ
          </span>
        </div>
      </div>
      <div ref={parentRef} role="rowgroup" className="h-[min(65dvh,40rem)] overflow-y-auto">
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {items.map((v) => {
            const op = rows[v.index];
            return (
              <div
                key={v.key}
                data-index={v.index}
                ref={virtualizer.measureElement}
                className="absolute inset-x-0"
                style={{ transform: `translateY(${v.start}px)` }}
              >
                {op ? <Row op={op} /> : <Spinner label="Загружаю ещё…" />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Row({ op }: { op: OperationView }) {
  const Icon = OPERATION_ICONS[op.type];
  return (
    <div
      role="row"
      className={cx('border-b border-line/60 px-2 py-2 text-sm hover:bg-paper/70', GRID)}
    >
      <div className="flex items-center justify-between gap-2 md:contents">
        <span role="cell" className="num text-xs text-muted md:text-sm">
          #{op.id}
        </span>
        <span role="cell" className="num text-xs text-muted md:text-sm md:text-ink">
          <span className="md:hidden">день </span>
          {op.day}
        </span>
      </div>
      <span role="cell" className="flex min-w-0 items-start gap-2">
        <Icon className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden />
        <span className="min-w-0">
          <span className="block font-bold">{operationTitle(op)}</span>
          <span className="block truncate text-xs text-muted">
            {op.source !== 'player' && <Badge className="mr-1">{SOURCE_LABELS[op.source]}</Badge>}
            {op.storeName}
            {op.type !== 'sale' && op.type !== 'purchase' ? ` · ${op.note}` : ''}
          </span>
        </span>
      </span>
      <span role="cell" className="num block text-xs text-ink-2">
        {op.lines.length === 0
          ? '—'
          : op.lines.map((l) => (
              <span key={l.productId} className="block">
                {l.productName} ×{l.qty}
                {l.qtyDelta !== 0 && (
                  <>
                    {' '}
                    · {l.qtyBefore} → <b className="text-ink">{l.qtyAfter}</b>
                  </>
                )}
              </span>
            ))}
      </span>
      <div className="mt-1 flex justify-between gap-2 md:contents">
        <span role="cell" className="text-right font-bold">
          <Money value={op.cashDelta} signed />
        </span>
        <span role="cell" className="num text-right text-ink-2">
          <span className="md:hidden">касса </span>
          {formatMoney(op.cashAfter)}
        </span>
        <span role="cell" className="text-right">
          {op.ownerDelta === 0 ? (
            <span className="text-muted">—</span>
          ) : (
            <Money value={op.ownerDelta} signed className="text-plum" />
          )}
        </span>
      </div>
    </div>
  );
}

function TotalCell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] font-bold tracking-wide text-ink-2 uppercase">{label}</p>
      <p className="num font-display font-semibold">{value}</p>
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <label className="flex items-center gap-1 rounded-xl bg-paper px-2 text-sm ring-1 ring-line focus-within:ring-2 focus-within:ring-mustard">
      <span className="text-xs font-bold text-muted">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent py-2 font-semibold focus:outline-none"
      >
        <option value="">все</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function DayInput({
  label,
  value,
  onChange,
  max,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  max: number;
}) {
  return (
    <label className="flex items-center gap-1 rounded-xl bg-paper px-2 text-sm ring-1 ring-line focus-within:ring-2 focus-within:ring-mustard">
      <span className="text-xs font-bold text-muted">{label}</span>
      <input
        type="number"
        min={1}
        max={max}
        value={value ?? ''}
        onChange={(e) =>
          onChange(e.target.value === '' ? undefined : Math.max(1, Number(e.target.value)))
        }
        className="num w-14 bg-transparent py-2 font-semibold focus:outline-none"
      />
    </label>
  );
}
