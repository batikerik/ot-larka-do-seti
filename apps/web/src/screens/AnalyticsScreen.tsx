import type {
  AdaptationPoint,
  AdaptationResponse,
  ForecastRow,
  GameView,
  ReportResponse,
} from '@game/domain';
import { ChartLine, RotateCcw, Sparkles, Wand2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ChartLegend, CHART_COLORS, DayChart, type ChartSeries } from '../components/DayChart.tsx';
import { Modal } from '../components/Modal.tsx';
import { ProductIcon } from '../components/ProductIcon.tsx';
import {
  Badge,
  Button,
  cx,
  Empty,
  ErrorBox,
  Money,
  SectionTitle,
  Spinner,
} from '../components/ui.tsx';
import { formatCoef, formatUnits, plural } from '../lib/format.ts';
import { useAdaptation, useReport, useResetAdaptation, useRuleMutation } from '../lib/queries.ts';
import { useStoreId } from '../lib/store-context.tsx';
import { useToast } from '../lib/toast.ts';

const PERIODS = [
  { days: 7, label: '7 дней' },
  { days: 14, label: '14 дней' },
  { days: 30, label: '30 дней' },
  { days: 0, label: 'Вся игра' },
] as const;

const num = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });

/**
 * Analytics: the period report (P&L and cash flow, with how they are computed) and the demand
 * adaptation — what the model sees, what it forecasts, and how that moves the automation.
 */
export function AnalyticsScreen({ game }: { game: GameView }) {
  const storeId = useStoreId();
  const [period, setPeriod] = useState<number>(7);
  // The last N days including the current one (its customers come with «Следующий день»).
  const dayFrom = period ? Math.max(1, game.day - period + 1) : 1;
  const storeName = game.stores.find((s) => s.id === storeId)?.name ?? '';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Период">
        {PERIODS.map((p) => (
          <button
            key={p.days}
            type="button"
            aria-pressed={period === p.days}
            onClick={() => setPeriod(p.days)}
            className={cx(
              'min-h-9 rounded-full px-3 text-sm font-bold ring-1 transition',
              period === p.days
                ? 'bg-ink text-white ring-ink'
                : 'bg-card text-ink-2 ring-line hover:bg-paper-2',
            )}
          >
            {p.label}
          </button>
        ))}
        <span className="text-sm text-muted">
          {storeName} · дни {dayFrom}–{game.day}
        </span>
      </div>
      <PeriodReport storeId={storeId} dayFrom={dayFrom} dayTo={game.day} />
      <AdaptationPanel storeId={storeId} days={period || 365} />
    </div>
  );
}

/* ---------------------------------------------------------------- period report */

function Row({
  label,
  value,
  strong,
  hint,
}: {
  label: string;
  value: number;
  strong?: boolean;
  hint?: string;
}) {
  return (
    <div
      className={cx(
        'flex items-baseline justify-between gap-3 py-1.5',
        strong && 'mt-1 border-t border-line pt-2 font-bold',
      )}
    >
      <dt>
        {label}
        {hint && <span className="block text-xs font-normal text-muted">{hint}</span>}
      </dt>
      <dd>
        <Money value={value} signed={!strong || value < 0} />
      </dd>
    </div>
  );
}

function PeriodReport(props: { storeId: number; dayFrom: number; dayTo: number }) {
  const report = useReport(props);
  if (report.isPending) return <Spinner />;
  if (report.isError)
    return <ErrorBox error={report.error} onRetry={() => void report.refetch()} />;
  const r: ReportResponse = report.data;
  const { pnl, cashFlow: cf, owner, counts } = r;

  return (
    <section
      className={cx('card p-4 sm:p-5', report.isPlaceholderData && 'opacity-60')}
      aria-labelledby="report-title"
    >
      <SectionTitle>
        <span id="report-title">Отчёт за период</span>
      </SectionTitle>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="mb-1 text-sm font-bold text-ink-2">Прибыль и убыток</h3>
          <dl className="text-sm">
            <Row label="Выручка" value={pnl.revenue} hint={`${counts.unitsSold} шт. продано`} />
            <Row
              label="Себестоимость проданного"
              value={-pnl.cogs}
              hint="по средней закупочной цене"
            />
            <Row label="Валовая прибыль" value={pnl.grossProfit} strong />
            <Row label="Аренда" value={-pnl.expenses.rent} />
            <Row label="Зарплата" value={-pnl.expenses.salary} />
            <Row label="Доставка" value={-pnl.expenses.delivery} />
            <Row label="Прибыль за период" value={pnl.profit} strong />
          </dl>
        </div>
        <div>
          <h3 className="mb-1 text-sm font-bold text-ink-2">Движение денег в кассе</h3>
          <dl className="text-sm">
            <Row label="Продажи" value={cf.sales} />
            <Row label="Закупки товара" value={cf.purchases} />
            <Row label="Расходы" value={cf.expenses} hint="аренда, зарплата, доставка" />
            {cf.upgrades !== 0 && <Row label="Расширения и открытие точек" value={cf.upgrades} />}
            {cf.transfers !== 0 && <Row label="Перемещения между точками" value={cf.transfers} />}
            {cf.capital !== 0 && <Row label="Стартовый капитал" value={cf.capital} />}
            {cf.deposits !== 0 && <Row label="Взносы владельца" value={cf.deposits} />}
            <Row label="Выведено владельцу" value={cf.withdrawals} />
            <Row label="Изменение кассы" value={cf.net} strong />
          </dl>
          <p className="mt-2 rounded-xl bg-plum-soft px-3 py-2 text-sm text-plum">
            Кошелёк владельца за период: <Money value={owner.net} signed /> (выведено{' '}
            <Money value={owner.withdrawn} />, внесено <Money value={owner.deposited} />) — это не
            расход и не выручка магазина.
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted">
        Операций: {counts.operations} · упущено {counts.missedUnits} шт. · отклонённых заказов{' '}
        {counts.rejectedOrders}
      </p>
      <details className="mt-3 rounded-xl bg-paper-2 px-3 py-2 text-sm text-ink-2">
        <summary className="cursor-pointer font-bold text-ink">Как считается</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <b>Прибыль</b> = выручка − себестоимость проданного − аренда − зарплата − доставка.
            Закупка сама по себе не расход: товар становится себестоимостью, только когда продан, по
            средневзвешенной закупочной цене.
          </li>
          <li>
            <b>Движение денег</b> — всё, что изменило кассу: закупки уменьшают её сразу, поэтому
            касса может уменьшиться при прибыльном периоде (деньги лежат в товаре на складе).
          </li>
          <li>
            <b>Расширение</b> (ларёк → магазин, новая точка) — вложение, а не расход: видно в
            движении денег, в прибыль не входит. <b>Перемещения</b> между точками по сети в сумме
            равны нулю.
          </li>
          <li>
            <b>Вывод владельцу</b> уменьшает кассу, но не прибыль: это деньги, которые игрок забрал
            себе. Они показаны отдельно, фиолетовым.
          </li>
          <li>
            Все суммы — по журналу операций за выбранные дни; их можно сверить на экранах «Журнал»
            (итоговая строка по фильтру) и «Сверка».
          </li>
        </ul>
      </details>
    </section>
  );
}

/* ---------------------------------------------------------------- adaptation */

function AdaptationPanel({ storeId, days }: { storeId: number; days: number }) {
  const query = useAdaptation(storeId, days);
  const [selected, setSelected] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const reset = useResetAdaptation();
  const toast = useToast();

  if (query.isPending) return <Spinner />;
  if (query.isError) return <ErrorBox error={query.error} onRetry={() => void query.refetch()} />;
  const a = query.data;
  const product = a.products.find((p) => p.productId === selected) ?? a.products[0];
  const s = a.settings;

  return (
    <section
      className={cx('card p-4 sm:p-5', query.isPlaceholderData && 'opacity-60')}
      aria-labelledby="adaptation-title"
    >
      <SectionTitle
        aside={
          <Button variant="ghost" icon={RotateCcw} onClick={() => setConfirm(true)}>
            Сбросить адаптацию
          </Button>
        }
      >
        <span id="adaptation-title">Адаптация спроса</span>
      </SectionTitle>

      <details className="mb-4 rounded-xl bg-paper-2 px-3 py-2 text-sm text-ink-2" open>
        <summary className="cursor-pointer font-bold text-ink">
          Что видит модель и что меняет
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <b>Начало:</b> спрос из каталога × трафик точки × цена (эластичность) × день недели.
            Настоящий спрос в каждой точке другой — у покупателей свой вкус, игра его не показывает.
          </li>
          <li>
            <b>Сигнал:</b> каждый день — сколько штук покупатели попросили: продано + не хватило
            товара + не дождались очереди. Упущенный спрос важен: по одним продажам пустая полка
            выглядела бы как «товар никому не нужен».
          </li>
          <li>
            <b>Правило:</b> коэффициент = спрос ÷ ожидание каталога, сглаженный (EWMA): новый ={' '}
            старый + α × (сегодняшний − старый), α = {num(s.alpha)}. Пределы {formatCoef(s.minCoef)}
            …{formatCoef(s.maxCoef)} — одна странная неделя не сломает модель.
          </li>
          <li>
            <b>Влияние:</b> прогноз = коэффициент × ожидание каталога на завтра. Правила автозаказа
            «по прогнозу» каждый вечер берут порог = {num(s.reorderDays)} дня прогноза и заказ ={' '}
            {num(s.orderDays)} дня. Покупателей модель не меняет, прошлые операции — тоже.
          </li>
          <li>
            <b>Хранение:</b> параметры и история — в базе (таблицы <code>adaptation_params</code>,{' '}
            <code>adaptation_history</code>), переживают перезапуск. Сброс возвращает модель к
            каталогу, журнал операций не трогает.
          </li>
        </ul>
      </details>

      <ForecastTable data={a} selectedId={product?.productId} onSelect={setSelected} />

      {product && <ProductDetail key={product.productId} data={a} product={product} />}

      <Modal open={confirm} onClose={() => setConfirm(false)} title="Сбросить адаптацию?">
        <p className="text-sm text-ink-2">
          Прогноз во всех точках вернётся к каталогу (коэффициент ×1,00), история обучения
          очистится. Журнал операций, деньги и остатки не изменятся. Модель начнёт учиться заново со
          следующего дня.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Отмена
          </Button>
          <Button
            variant="danger"
            icon={RotateCcw}
            loading={reset.isPending}
            onClick={() =>
              reset.mutate(undefined, {
                onSuccess: () => {
                  setConfirm(false);
                  toast({ message: 'Адаптация сброшена: прогноз снова равен каталогу' });
                },
                onError: (e) => toast({ tone: 'error', message: e.message }),
              })
            }
          >
            Сбросить
          </Button>
        </div>
      </Modal>
    </section>
  );
}

function ForecastTable({
  data,
  selectedId,
  onSelect,
}: {
  data: AdaptationResponse;
  selectedId: number | undefined;
  onSelect: (id: number) => void;
}) {
  return (
    <div className="mb-4">
      <h3 className="mb-2 text-sm font-bold text-ink-2">
        Прогноз на день {data.day}, шт. — нажмите товар, чтобы увидеть график
      </h3>
      <div className="hidden grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,0.8fr))_minmax(0,1.6fr)] gap-2 px-3 pb-1 text-xs text-muted lg:grid">
        <span>Товар</span>
        <span className="text-right">Каталог</span>
        <span className="text-right">Прогноз</span>
        <span className="text-right">Коэффициент</span>
        <span className="pl-3">Автозаказ</span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {data.products.map((p) => (
          <li key={p.productId}>
            <div
              className={cx(
                'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-xl px-3 py-2 ring-1 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,0.8fr))_minmax(0,1.6fr)]',
                p.productId === selectedId ? 'bg-terra-soft/50 ring-terra' : 'ring-line',
              )}
            >
              <button
                type="button"
                onClick={() => onSelect(p.productId)}
                aria-pressed={p.productId === selectedId}
                className="flex min-h-9 min-w-0 items-center gap-2 text-left font-bold"
              >
                <ProductIcon name={p.icon} className="size-4 shrink-0" />
                <span className="truncate">{p.name}</span>
              </button>
              <span className="num text-right text-sm lg:order-none">
                <span className="text-muted lg:hidden">каталог </span>
                {formatUnits(p.baseline)}
              </span>
              <span className="num text-sm font-bold lg:text-right">
                <span className="font-normal text-muted lg:hidden">прогноз </span>
                {formatUnits(p.forecast)}
                {p.sellable < p.forecast * 0.995 && (
                  <span
                    className="block text-xs font-normal text-muted"
                    title="Касса обслужит не всех: правило закупает под эту часть спроса"
                  >
                    касса успеет {formatUnits(p.sellable)}
                  </span>
                )}
              </span>
              <span className="num text-right text-sm">
                <CoefBadge coef={p.coef} days={p.days} />
              </span>
              <div className="col-span-2 lg:col-span-1 lg:pl-3">
                <RuleAction data={data} product={p} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CoefBadge({ coef, days }: { coef: number; days: number }) {
  const tone = days === 0 ? 'neutral' : coef > 1.05 ? 'bottle' : coef < 0.95 ? 'loss' : 'neutral';
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      <Badge tone={tone}>{formatCoef(coef)}</Badge>
      <span className="text-xs text-muted">
        {days} {plural(days, 'день', 'дня', 'дней')}
      </span>
    </span>
  );
}

function RuleAction({ data, product: p }: { data: AdaptationResponse; product: ForecastRow }) {
  const mutation = useRuleMutation();
  const toast = useToast();
  const rec = p.recommended;
  const onError = (e: Error) => toast({ tone: 'error', message: e.message });
  const text = (
    <span className="text-xs text-ink-2">
      порог <b className="num">{rec.threshold}</b> · заказ <b className="num">{rec.orderQty}</b>
    </span>
  );

  if (!data.automationUnlocked) {
    return (
      <p className="text-xs text-muted">Рекомендация: {text} — автозаказ откроется в магазине</p>
    );
  }
  if (!p.rule) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {text}
        <Button
          variant="secondary"
          icon={Wand2}
          className="min-h-8 px-3 py-1 text-xs"
          loading={mutation.isPending}
          onClick={() =>
            mutation.mutate(
              {
                type: 'create',
                rule: {
                  storeId: data.storeId,
                  productId: p.productId,
                  threshold: rec.threshold,
                  orderQty: rec.orderQty,
                  maxCashPct: 50,
                  adaptive: true,
                },
              },
              {
                onSuccess: () =>
                  toast({ message: `Правило по прогнозу для «${p.name}» добавлено` }),
                onError,
              },
            )
          }
        >
          Правило по прогнозу
        </Button>
      </div>
    );
  }
  if (p.rule.adaptive) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="terra">
          <Sparkles className="size-3" aria-hidden />
          правило #{p.rule.id} по прогнозу
        </Badge>
        {text}
        {!p.rule.enabled && <Badge tone="neutral">выключено</Badge>}
      </div>
    );
  }
  const differs = p.rule.threshold !== rec.threshold || p.rule.orderQty !== rec.orderQty;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-ink-2">
        #{p.rule.id} вручную: <b className="num">{p.rule.threshold}</b> /{' '}
        <b className="num">{p.rule.orderQty}</b>
        {differs && (
          <>
            {' '}
            → совет <b className="num">{rec.threshold}</b> / <b className="num">{rec.orderQty}</b>
          </>
        )}
      </span>
      <Button
        variant="secondary"
        icon={Sparkles}
        className="min-h-8 px-3 py-1 text-xs"
        loading={mutation.isPending}
        onClick={() =>
          mutation.mutate(
            { type: 'update', id: p.rule!.id, patch: { adaptive: true } },
            {
              onSuccess: () => toast({ message: `Правило #${p.rule!.id} теперь по прогнозу` }),
              onError,
            },
          )
        }
      >
        По прогнозу
      </Button>
    </div>
  );
}

function ProductDetail({ data, product }: { data: AdaptationResponse; product: ForecastRow }) {
  const points = data.history.filter((h) => h.productId === product.productId);
  if (points.length === 0) {
    return (
      <Empty icon={ChartLine} title={`По «${product.name}» ещё нет данных`}>
        Модель учится на симулированных днях. Нажмите «Следующий день» или прокрутите несколько дней
        — здесь появятся график прогноз/факт и объяснение изменений.
      </Empty>
    );
  }
  const days = points.map((p) => p.day);
  const series: ChartSeries[] = [
    {
      name: 'Факт: спрос',
      kind: 'bar',
      color: CHART_COLORS.fact,
      values: points.map((p) => p.actual),
    },
    {
      name: 'Прогноз модели',
      kind: 'line',
      color: CHART_COLORS.forecast,
      values: points.map((p) => p.forecast),
    },
    {
      name: 'Каталог',
      kind: 'dashed',
      color: CHART_COLORS.reference,
      values: points.map((p) => p.baseline),
    },
  ];
  const coefSeries: ChartSeries[] = [
    {
      name: 'Коэффициент',
      kind: 'line',
      color: CHART_COLORS.forecast,
      values: points.map((p) => p.coefAfter),
    },
  ];
  const detail = (i: number): ReactNode => {
    const p = points[i]!;
    return (
      <p className="mt-1 text-white/70">
        продано {p.sold}, не хватило {p.missedStockout}, очередь {p.missedQueue}
      </p>
    );
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <figure className="min-w-0">
          <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-bold">{product.name}: прогноз и факт, шт./день</span>
            <ChartLegend series={series} />
          </figcaption>
          <DayChart
            label={`${product.name}: спрос по дням, прогноз модели и ожидание каталога`}
            days={days}
            series={series}
            format={formatUnits}
            extra={detail}
          />
        </figure>
        <figure className="min-w-0">
          <figcaption className="mb-2 text-sm font-bold">
            Коэффициент спроса после каждого дня
            <span className="block text-xs font-normal text-muted">
              ×1,00 — ровно как в каталоге; выше — здесь любят этот товар сильнее. Шкала — от
              нижнего до верхнего предела модели.
            </span>
          </figcaption>
          <DayChart
            label={`${product.name}: коэффициент спроса по дням`}
            days={days}
            series={coefSeries}
            references={[{ value: 1, label: 'каталог ×1' }]}
            yDomain={[data.settings.minCoef, data.settings.maxCoef]}
            format={(v) => formatCoef(v).slice(1)}
            height={160}
          />
        </figure>
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <WhyChanged data={data} product={product} />
        <DaysTable points={points} />
      </div>
    </div>
  );
}

/** Plain-language account of the latest update and what it did to the reorder point. */
function WhyChanged({ data, product: p }: { data: AdaptationResponse; product: ForecastRow }) {
  const last = p.last;
  if (!last) return null;
  const alpha = data.settings.alpha;
  const ratio = last.actual / last.baseline;
  // Same weekday, price and service capacity, the old coefficient: isolates the new data.
  const share = p.forecast > 0 ? p.sellable / p.forecast : 1;
  const capped = share < 0.995;
  const before = last.coefBefore * p.baseline * share;
  const t = (f: number) => Math.max(1, Math.ceil(f * data.settings.reorderDays));
  const q = (f: number) => Math.max(1, Math.ceil(f * data.settings.orderDays));
  const up = last.coefAfter > last.coefBefore;

  return (
    <section className="rounded-2xl bg-paper-2 p-4 text-sm text-ink-2" aria-live="polite">
      <h3 className="mb-2 font-display text-sm font-semibold text-ink">Почему изменился прогноз</h3>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>
          День {last.day}: покупатели попросили <b className="num">{last.actual} шт.</b> — продано{' '}
          {last.sold}, не хватило товара {last.missedStockout}, не дождались очереди{' '}
          {last.missedQueue}.
        </li>
        <li>
          Модель ждала <b className="num">{formatUnits(last.forecast)} шт.</b> (каталог{' '}
          {formatUnits(last.baseline)} {formatCoef(last.coefBefore)}). Спрос к каталогу ={' '}
          <span className="num">
            {formatUnits(last.actual)} ÷ {formatUnits(last.baseline)} = {num(ratio)}
          </span>
          .
        </li>
        <li>
          Новый коэффициент ={' '}
          <span className="num">
            {num(last.coefBefore)} + {num(alpha)} × ({num(ratio)} − {num(last.coefBefore)}) ={' '}
          </span>
          <b className="num">{num(last.coefAfter)}</b>
          {last.coefAfter === data.settings.maxCoef || last.coefAfter === data.settings.minCoef
            ? ' (упёрся в предел)'
            : ''}
          : спрос {up ? 'выше' : 'ниже'}, чем думала модель.
        </li>
        <li>
          Прогноз на день {data.day}: каталог {formatUnits(p.baseline)} {formatCoef(p.coef)} ={' '}
          <b className="num">{formatUnits(p.forecast)} шт.</b>
          {capped && (
            <>
              . Всем покупателям точки касса не успеет: до очереди дойдут примерно{' '}
              <b className="num">{formatUnits(p.sellable)} шт.</b> — под них правило и закупает
            </>
          )}
        </li>
        <li>
          Порог автозаказа: со старым коэффициентом был бы <b className="num">{t(before)}</b> (заказ{' '}
          {q(before)}), с новым — <b className="num">{p.recommended.threshold}</b> (заказ{' '}
          {p.recommended.orderQty}).
          {p.rule?.adaptive
            ? ` Правило #${p.rule.id} применит его сегодня вечером.`
            : ' Это рекомендация: правило по прогнозу применило бы её само.'}
        </li>
      </ol>
    </section>
  );
}

/** The table view of the chart: every day the model saw, newest first. */
function DaysTable({ points }: { points: AdaptationPoint[] }) {
  const rows = [...points].reverse();
  const movers = new Set(
    [...points]
      .sort((a, b) => Math.abs(b.coefAfter - b.coefBefore) - Math.abs(a.coefAfter - a.coefBefore))
      .slice(0, 3)
      .map((p) => p.day),
  );
  return (
    <section>
      <h3 className="mb-1 text-sm font-bold text-ink-2">Дни, которые сдвинули оценку</h3>
      <p className="mb-2 text-xs text-muted">Отмечены три дня с самым большим сдвигом.</p>
      <div className="max-h-80 overflow-auto rounded-xl ring-1 ring-line">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-paper-2 text-muted">
            <tr>
              <th className="px-2 py-1.5 text-left font-semibold">День</th>
              <th className="px-2 py-1.5 text-right font-semibold">Спрос</th>
              <th
                className="px-2 py-1.5 text-right font-semibold"
                title="Продано / не хватило / очередь"
              >
                Прод./нет/очер.
              </th>
              <th className="px-2 py-1.5 text-right font-semibold">Ждали</th>
              <th className="px-2 py-1.5 text-right font-semibold">Коэф.</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const delta = p.coefAfter - p.coefBefore;
              return (
                <tr
                  key={p.day}
                  className={cx('border-t border-line', movers.has(p.day) && 'bg-mustard-soft/60')}
                >
                  <td className="num px-2 py-1">{p.day}</td>
                  <td className="num px-2 py-1 text-right font-bold">{p.actual}</td>
                  <td className="num px-2 py-1 text-right">
                    {p.sold}/{p.missedStockout}/{p.missedQueue}
                  </td>
                  <td className="num px-2 py-1 text-right">{formatUnits(p.forecast)}</td>
                  <td className="num px-2 py-1 text-right whitespace-nowrap">
                    {num(p.coefAfter)}{' '}
                    <span
                      className={delta > 0 ? 'text-bottle' : delta < 0 ? 'text-loss' : 'text-muted'}
                    >
                      {delta >= 0 ? '+' : '−'}
                      {num(Math.abs(delta))}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
