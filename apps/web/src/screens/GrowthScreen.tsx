import type {
  GameView,
  NetworkStoreRow,
  ProgressResponse,
  RequirementStatus,
  Stage,
} from '@game/domain';
import {
  ArrowRight,
  Check,
  CircleDashed,
  Lock,
  MapPin,
  Network,
  RotateCcw,
  Store,
  Tent,
  UserPlus,
  UserMinus,
} from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { ChainMap } from '../components/ChainMap.tsx';
import { Modal } from '../components/Modal.tsx';
import { Badge, Button, cx, ErrorBox, Money, SectionTitle, Spinner } from '../components/ui.tsx';
import { formatMoney, kopecksToInput, parseRubles } from '../lib/format.ts';
import {
  useAdvanceStage,
  useCashier,
  useNewGame,
  useOpenStore,
  useProgress,
} from '../lib/queries.ts';
import { useSetStore } from '../lib/store-context.tsx';
import { useToast } from '../lib/toast.ts';

const STAGES: { id: Stage; label: string; icon: typeof Tent; text: string }[] = [
  { id: 'stall', label: 'Ларёк', icon: Tent, text: '6 товаров, склад 200 шт., всё вручную' },
  {
    id: 'shop',
    label: 'Магазин',
    icon: Store,
    text: '12 товаров, склад 800 шт., автозаказ, кассир',
  },
  { id: 'chain', label: 'Торговая сеть', icon: Network, text: 'до 4 точек, перемещения, сводка' },
];

/**
 * Growth: where the business is, what the next stage needs (met / missing, with numbers),
 * what it unlocks and why it is worth it. At the chain stage — the network dashboard.
 */
export function GrowthScreen({ game }: { game: GameView }) {
  const progress = useProgress();
  if (progress.isPending) return <Spinner />;
  if (progress.isError) {
    return <ErrorBox error={progress.error} onRetry={() => void progress.refetch()} />;
  }
  const data = progress.data;

  return (
    <div className="flex flex-col gap-4">
      <StageTrack stage={game.stage} />
      {data.progress.next && <NextStage data={data} />}
      {game.stage !== 'stall' && <Cashiers game={game} />}
      {game.stage === 'chain' && (
        <>
          <NetworkDashboard rows={data.network} />
          <OpenStore game={game} data={data} />
        </>
      )}
      <section className="card p-4 text-sm text-ink-2 sm:p-5">
        <SectionTitle>Как считается прогресс</SectionTitle>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <b>Капитал</b> — деньги во всех кассах плюс товар на складах по закупочной цене. Деньги
            в кошельке владельца не считаются: они уже не принадлежат бизнесу.
          </li>
          <li>
            <b>День без убытка</b> — закрытый день, в котором выручка покрыла себестоимость
            проданного, аренду, зарплату и доставку.
          </li>
          <li>
            <b>Прибыль за 7 дней</b> — то же самое за последние семь закрытых дней по всем точкам.
          </li>
        </ul>
      </section>
      <NewGame game={game} />
    </div>
  );
}

/** Start over from a stall. The journal cannot be deleted row by row, so the game is recreated. */
function NewGame({ game }: { game: GameView }) {
  const [open, setOpen] = useState(false);
  const [seedInput, setSeedInput] = useState(String(game.seed));
  const newGame = useNewGame();
  const setStore = useSetStore();
  const toast = useToast();
  const seedId = useId();
  const seed = /^\d{1,9}$/.test(seedInput.trim()) ? Number(seedInput.trim()) : null;

  return (
    <section className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm sm:p-5">
      <div>
        <SectionTitle>Новая игра</SectionTitle>
        <p className="text-ink-2">
          Начать заново с ларька. Зерно игры: <span className="num">{game.seed}</span> — с тем же
          зерном и теми же действиями игра пройдёт точно так же.
        </p>
      </div>
      <Button variant="ghost" icon={RotateCcw} onClick={() => setOpen(true)}>
        Начать новую игру
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Начать новую игру?">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (seed === null) return;
            newGame.mutate(seed, {
              onSuccess: () => {
                setOpen(false);
                setStore(1);
                window.location.hash = '#/shop';
                toast({ message: `Новая игра начата, зерно ${seed}` });
              },
              onError: (err) => toast({ tone: 'error', message: err.message }),
            });
          }}
        >
          <p className="text-ink-2">
            Удалятся все точки, журнал операций, правила и адаптация. Отменить это нельзя.
          </p>
          <label htmlFor={seedId} className="flex flex-col gap-1 font-semibold">
            Зерно случайности
            <input
              id={seedId}
              inputMode="numeric"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
              aria-invalid={seed === null}
              className="num w-full rounded-xl bg-paper px-3 py-2 font-semibold ring-1 ring-line"
            />
            <span className="text-xs font-normal text-muted">
              Целое число от 0 до 999 999 999. Одинаковое зерно — одинаковые покупатели.
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setOpen(false)}>
              Отмена
            </Button>
            <Button
              variant="danger"
              type="submit"
              icon={RotateCcw}
              loading={newGame.isPending}
              disabled={seed === null}
            >
              Начать заново
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}

function StageTrack({ stage }: { stage: Stage }) {
  const current = STAGES.findIndex((s) => s.id === stage);
  return (
    <ol className="card grid gap-2 p-3 sm:grid-cols-3 sm:p-4" aria-label="Этапы развития">
      {STAGES.map((s, i) => {
        const Icon = s.icon;
        const done = i < current;
        const here = i === current;
        return (
          <li
            key={s.id}
            aria-current={here ? 'step' : undefined}
            className={cx(
              'flex items-center gap-3 rounded-2xl p-3',
              here
                ? 'bg-terra text-white'
                : done
                  ? 'bg-bottle-soft text-bottle'
                  : 'bg-paper-2 text-muted',
            )}
          >
            <span
              className={cx(
                'grid size-10 shrink-0 place-items-center rounded-xl',
                here ? 'bg-white/20' : 'bg-card',
              )}
            >
              {done ? (
                <Check className="size-5" aria-hidden />
              ) : (
                <Icon className="size-5" aria-hidden />
              )}
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold">
                {s.label}
                {here && <span className="sr-only"> — вы здесь</span>}
              </p>
              <p className={cx('text-xs', here ? 'text-white/85' : '')}>{s.text}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function NextStage({ data }: { data: ProgressResponse }) {
  const next = data.progress.next!;
  const advance = useAdvanceStage();
  const toast = useToast();
  const label = STAGES.find((s) => s.id === next.to)!.label;

  return (
    <section className="card p-4 sm:p-5">
      <SectionTitle
        aside={next.ready ? <Badge tone="bottle">Всё готово</Badge> : <Badge>В пути</Badge>}
      >
        Следующий этап: {label}
      </SectionTitle>
      <p className="mb-4 text-sm text-ink-2">{next.why}</p>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-bold">Условия</h3>
          <ul className="flex flex-col gap-3">
            {next.requirements.map((r) => (
              <Requirement key={r.id} r={r} />
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-bold">Что откроется</h3>
          <ul className="flex flex-col gap-1.5 text-sm">
            {next.unlocks.map((u) => (
              <li key={u} className="flex gap-2">
                <ArrowRight className="mt-0.5 size-4 shrink-0 text-terra" aria-hidden />
                {u}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          icon={next.ready ? ArrowRight : Lock}
          disabled={!next.ready}
          loading={advance.isPending}
          onClick={() =>
            advance.mutate(undefined, {
              onSuccess: () => toast({ message: `Поздравляем: теперь у вас «${label}»!` }),
            })
          }
        >
          {next.to === 'shop'
            ? `Превратить ларёк в магазин — ${formatMoney(next.cost)}`
            : 'Стать торговой сетью'}
        </Button>
        {next.cost > 0 && (
          <span className="text-xs text-muted">
            Оплата из кассы точки — это вложение, а не расход: в прибыль за период не входит, в
            журнале видна как «Расширение».
          </span>
        )}
      </div>
      {advance.error && (
        <p
          role="alert"
          className="mt-3 rounded-xl bg-loss-soft p-3 text-sm font-semibold text-loss"
        >
          {advance.error.message}
        </p>
      )}
    </section>
  );
}

function Requirement({ r }: { r: RequirementStatus }) {
  const pct = Math.max(0, Math.min(100, Math.round((r.current / r.target) * 100)));
  const fmt = (v: number) => (r.kind === 'money' ? formatMoney(v) : String(v));
  const missing = r.target - r.current;
  return (
    <li>
      <div className="flex items-start justify-between gap-2 text-sm">
        <span className="flex items-center gap-1.5 font-semibold">
          {r.met ? (
            <Check className="size-4 text-bottle" aria-label="Выполнено" />
          ) : (
            <CircleDashed className="size-4 text-muted" aria-label="Не выполнено" />
          )}
          {r.label}
        </span>
        <span className="num text-right whitespace-nowrap">
          <b>{fmt(r.current)}</b> / {fmt(r.target)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={r.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="mt-1 h-2 overflow-hidden rounded-full bg-paper-2"
      >
        <div
          className={cx(
            'h-full rounded-full transition-[width]',
            r.met ? 'bg-bottle' : 'bg-mustard',
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      {!r.met && <p className="mt-0.5 text-xs text-muted">Не хватает: {fmt(missing)}</p>}
    </li>
  );
}

function Cashiers({ game }: { game: GameView }) {
  const cashier = useCashier();
  const toast = useToast();
  return (
    <section className="card p-4 sm:p-5">
      <SectionTitle>Кассиры</SectionTitle>
      <p className="mb-3 text-sm text-ink-2">
        Без кассира вы обслуживаете ограниченное число покупателей в день, остальные уходят из
        очереди. Кассир обслуживает ещё 120 человек в день; его зарплата — расход, она списывается
        каждое утро вместе с арендой.
      </p>
      <ul className="grid gap-2 md:grid-cols-2">
        {game.stores.map((s) => (
          <li
            key={s.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper-2 p-3"
          >
            <div className="min-w-0">
              <p className="font-semibold">{s.name}</p>
              <p className="text-xs text-ink-2">
                Обслуживает до <b className="num">{s.serviceCapacity}</b> покупателей в день · утром
                списывается {formatMoney(s.dailyCosts)}
              </p>
            </div>
            <Button
              variant={s.hasCashier ? 'ghost' : 'secondary'}
              icon={s.hasCashier ? UserMinus : UserPlus}
              loading={cashier.isPending && cashier.variables?.storeId === s.id}
              onClick={() =>
                cashier.mutate(
                  { storeId: s.id, hired: !s.hasCashier },
                  {
                    onSuccess: () =>
                      toast({
                        message: s.hasCashier
                          ? `Кассир в «${s.name}» уволен`
                          : `В «${s.name}» нанят кассир`,
                      }),
                    onError: (e) => toast({ tone: 'error', message: e.message }),
                  },
                )
              }
            >
              {s.hasCashier ? 'Уволить кассира' : 'Нанять кассира'}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NetworkDashboard({ rows }: { rows: NetworkStoreRow[] }) {
  const setStore = useSetStore();
  const sum = (k: 'cash' | 'stockValue' | 'revenue' | 'profit' | 'missedUnits' | 'unitsSold') =>
    rows.reduce((s, r) => s + r[k], 0);
  const goTo = (id: number) => {
    setStore(id);
    window.location.hash = '/shop';
  };
  return (
    <section className="card p-4 sm:p-5">
      <SectionTitle
        aside={<span className="text-xs text-muted">за последние 7 закрытых дней</span>}
      >
        Сводка по сети
      </SectionTitle>
      <ChainMap rows={rows} onPick={goTo} />
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead className="text-left text-xs text-muted">
            <tr className="border-b border-line">
              <th className="py-2 pr-2 font-semibold">Точка</th>
              <th className="px-2 text-right font-semibold">Касса</th>
              <th className="px-2 text-right font-semibold">Товар по закупке</th>
              <th className="px-2 text-right font-semibold">Склад</th>
              <th className="px-2 text-right font-semibold">Выручка</th>
              <th className="px-2 text-right font-semibold">Прибыль</th>
              <th className="px-2 text-right font-semibold">Упущено</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.storeId} className="border-b border-line/60">
                <td className="py-2 pr-2">
                  <button
                    type="button"
                    onClick={() => goTo(r.storeId)}
                    className="text-left font-semibold hover:text-terra-dark"
                  >
                    {r.name}
                  </button>
                  <p className="text-xs text-muted">
                    {r.levelLabel}
                    {r.hasCashier ? ' · с кассиром' : ''}
                  </p>
                </td>
                <td className="px-2 text-right">
                  <Money value={r.cash} />
                </td>
                <td className="px-2 text-right">
                  <Money value={r.stockValue} />
                </td>
                <td className="num px-2 text-right">
                  {r.unitsOnHand} / {r.capacity}
                </td>
                <td className="px-2 text-right">
                  <Money value={r.revenue} />
                </td>
                <td className="px-2 text-right">
                  <Money value={r.profit} signed />
                </td>
                <td className={cx('num px-2 text-right', r.missedUnits > 0 && 'text-loss')}>
                  {r.missedUnits} шт.
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-bold">
              <td className="py-2 pr-2">Вся сеть ({rows.length})</td>
              <td className="px-2 text-right">
                <Money value={sum('cash')} />
              </td>
              <td className="px-2 text-right">
                <Money value={sum('stockValue')} />
              </td>
              <td />
              <td className="px-2 text-right">
                <Money value={sum('revenue')} />
              </td>
              <td className="px-2 text-right">
                <Money value={sum('profit')} signed />
              </td>
              <td className="num px-2 text-right">{sum('missedUnits')} шт.</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

const NAMES = ['Магазин у парка', 'Магазин на Садовой', 'Магазин у вокзала', 'Магазин в центре'];

function OpenStore({ game, data }: { game: GameView; data: ProgressResponse }) {
  const open = useOpenStore();
  const toast = useToast();
  const setStore = useSetStore();
  const free = NAMES.find((n) => !game.stores.some((s) => s.name === n)) ?? '';
  const [name, setName] = useState(free);
  const richest = [...game.stores].sort((a, b) => b.cash - a.cash)[0]!;
  const [fundingId, setFundingId] = useState(richest.id);
  const [cashInput, setCashInput] = useState(kopecksToInput(data.newStore.minStartCash));
  const ids = { name: useId(), funding: useId(), cash: useId() };
  const startCash = parseRubles(cashInput);
  const funding = game.stores.find((s) => s.id === fundingId) ?? richest;
  const total = data.newStore.fee + (startCash ?? 0);
  const after = funding.cash - total;
  const blocked = data.newStore.blockedBy;

  return (
    <section className="card p-4 sm:p-5">
      <SectionTitle>Открыть новую точку</SectionTitle>
      {blocked ? (
        <p className="text-sm text-ink-2">{blocked}</p>
      ) : (
        <form
          className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]"
          onSubmit={(e) => {
            e.preventDefault();
            if (startCash === null) return;
            open.mutate(
              { name: name.trim(), fundingStoreId: fundingId, startCash },
              {
                onSuccess: (r) => {
                  toast({ message: `Открыта точка «${name.trim()}»` });
                  const created = r as { game: GameView };
                  const opened = created.game.stores.find((s) => s.name === name.trim());
                  if (opened) setStore(opened.id);
                  setName(
                    NAMES.find(
                      (n) => n !== name.trim() && !game.stores.some((s) => s.name === n),
                    ) ?? '',
                  );
                },
              },
            );
          }}
        >
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ink-2">
              У новой точки свои касса, склад, цены и история. Покупатели в другом районе хотят
              другого — спрос придётся узнавать заново. Открытие стоит{' '}
              <b>{formatMoney(data.newStore.fee)}</b> и оплачивается из кассы выбранной точки; она
              же передаёт новой стартовую кассу (минимум {formatMoney(data.newStore.minStartCash)} —
              на аренду и первые закупки).
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-sm font-bold" htmlFor={ids.name}>
                Название
                <input
                  id={ids.name}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={40}
                  className="mt-1 w-full rounded-xl bg-paper px-3 py-2 font-semibold ring-1 ring-line"
                />
              </label>
              <label className="text-sm font-bold" htmlFor={ids.funding}>
                Платит точка
                <select
                  id={ids.funding}
                  value={fundingId}
                  onChange={(e) => setFundingId(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl bg-paper px-3 py-2 font-semibold ring-1 ring-line"
                >
                  {game.stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {formatMoney(s.cash)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-bold" htmlFor={ids.cash}>
                Стартовая касса, ₽
                <input
                  id={ids.cash}
                  inputMode="decimal"
                  value={cashInput}
                  onChange={(e) => setCashInput(e.target.value)}
                  className="num mt-1 w-full rounded-xl bg-paper px-3 py-2 font-semibold ring-1 ring-line"
                />
              </label>
            </div>
          </div>
          <div className="flex flex-col gap-2 rounded-2xl bg-paper-2 p-3 text-sm">
            <Row label="Открытие" value={<Money value={-data.newStore.fee} signed />} />
            <Row
              label="Стартовая касса"
              value={startCash === null ? '—' : <Money value={-startCash} signed />}
            />
            <Row
              label={`Касса «${funding.name}» после`}
              value={<Money value={after} className={after < 0 ? 'text-loss' : ''} />}
            />
            {after < 0 && (
              <p className="text-xs font-semibold text-loss">
                Не хватает {formatMoney(-after)} — накопите или выберите другую точку.
              </p>
            )}
            {open.error && (
              <p
                role="alert"
                className="rounded-lg bg-loss-soft p-2 text-xs font-semibold text-loss"
              >
                {open.error.message}
              </p>
            )}
            <Button
              type="submit"
              variant="primary"
              icon={MapPin}
              loading={open.isPending}
              disabled={startCash === null || after < 0 || name.trim().length < 2}
            >
              Открыть за {formatMoney(total)}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-ink-2">{label}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}
