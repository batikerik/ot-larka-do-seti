import { ADAPTATION, type GameView, type RuleView, type StockRow } from '@game/domain';
import { Bot, Lock, Pencil, Plus, Sparkles, Trash2, WandSparkles, Zap } from 'lucide-react';
import { useId, useState } from 'react';
import { Feed } from '../components/Feed.tsx';
import { Modal } from '../components/Modal.tsx';
import { ProductIcon } from '../components/ProductIcon.tsx';
import { Badge, Button, cx, Empty, ErrorBox, SectionTitle, Spinner } from '../components/ui.tsx';
import { formatMoney, formatUnits, plural } from '../lib/format.ts';
import { useRuleMutation, useRules, useStock } from '../lib/queries.ts';
import { useStoreId } from '../lib/store-context.tsx';
import { useToast } from '../lib/toast.ts';

type Editing = { mode: 'create'; productId?: number } | { mode: 'edit'; rule: RuleView };

/**
 * Automation rules: "if stock of X falls below the threshold, order N units in the evening".
 * Every order or refusal a rule makes is an operation in the journal, tagged with the rule.
 */
export function AutomationScreen({ game }: { game: GameView }) {
  const storeId = useStoreId();
  const rules = useRules();
  const stock = useStock(storeId);
  const mutation = useRuleMutation();
  const toast = useToast();
  const [editing, setEditing] = useState<Editing | null>(null);

  if (game.stage === 'stall') {
    return (
      <section className="card">
        <Empty icon={Lock} title="Автоматизация откроется в магазине">
          <p>
            Пока у вас ларёк, закупки и продажи — вручную. Когда ларёк станет магазином, здесь
            появятся правила: «если остаток меньше порога — заказать N шт.».
          </p>
          <a href="#/growth" className="mt-2 inline-block font-bold text-terra-dark underline">
            Что нужно для магазина
          </a>
        </Empty>
      </section>
    );
  }
  if (rules.isPending || stock.isPending) return <Spinner />;
  if (rules.isError) return <ErrorBox error={rules.error} onRetry={() => void rules.refetch()} />;
  if (stock.isError) return <ErrorBox error={stock.error} onRetry={() => void stock.refetch()} />;

  const storeRules = rules.data.filter((r) => r.storeId === storeId);
  const storeName = game.stores.find((s) => s.id === storeId)?.name;
  const covered = new Set(storeRules.map((r) => r.productId));
  const uncovered = stock.data.filter((s) => !covered.has(s.productId));

  const quickStart = async () => {
    for (const s of uncovered) {
      await mutation.mutateAsync({
        type: 'create',
        rule: { storeId, productId: s.productId, threshold: 10, orderQty: 30, maxCashPct: 50 },
      });
    }
    toast({
      message: `Добавлено ${uncovered.length} ${plural(uncovered.length, 'правило', 'правила', 'правил')}: порог 10 шт., заказ 30 шт., не больше 50% кассы`,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="card p-4 sm:p-5">
        <SectionTitle
          aside={
            <Button variant="primary" icon={Plus} onClick={() => setEditing({ mode: 'create' })}>
              Новое правило
            </Button>
          }
        >
          Автоматизация
        </SectionTitle>
        <p className="max-w-3xl text-sm text-ink-2">
          Правило: <b>если остаток товара меньше порога — вечером заказать N шт.</b> Правила
          проверяются в конце каждого дня по порядку номеров, поэтому первые получают деньги
          первыми. Если денег или места на складе не хватает, правило закажет сколько сможет, а если
          не может ни одной штуки — запишет отказ с причиной. Каждый автозаказ виден в журнале с
          пометкой «Автоматизация».
        </p>
      </section>

      {game.stores.length > 1 && (
        <p className="text-sm text-ink-2">
          Правила точки <b>«{storeName}»</b>. Другую точку выберите в шапке — у каждой свои правила.
        </p>
      )}
      {storeRules.length === 0 ? (
        <section className="card">
          <Empty icon={Bot} title="Правил пока нет">
            <p>
              Без правил полки пустеют, пока вы прокручиваете дни. Начните с одного правила на
              каждый товар — потом подстроите пороги.
            </p>
            <Button
              className="mt-3"
              variant="primary"
              icon={WandSparkles}
              loading={mutation.isPending}
              onClick={() => void quickStart()}
            >
              Правило на каждый товар
            </Button>
          </Empty>
        </section>
      ) : (
        <>
          <ul className="grid gap-3 lg:grid-cols-2">
            {storeRules.map((rule) => (
              <RuleCard
                key={rule.id}
                rule={rule}
                onEdit={() => setEditing({ mode: 'edit', rule })}
              />
            ))}
          </ul>
          {uncovered.length > 0 && (
            <p className="text-sm text-muted">
              Без правила: {uncovered.map((s) => s.name).join(', ')}.{' '}
              <button
                type="button"
                className="font-bold text-terra-dark underline"
                onClick={() => void quickStart()}
                disabled={mutation.isPending}
              >
                Добавить для них стандартные правила
              </button>
            </p>
          )}
        </>
      )}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.mode === 'edit' ? `Правило #${editing.rule.id}` : 'Новое правило'}
      >
        {editing && (
          <RuleForm
            key={editing.mode === 'edit' ? editing.rule.id : 'new'}
            game={game}
            storeId={storeId}
            stock={stock.data}
            editing={editing}
            onDone={() => setEditing(null)}
          />
        )}
      </Modal>
    </div>
  );
}

function RuleCard({ rule, onEdit }: { rule: RuleView; onEdit: () => void }) {
  const mutation = useRuleMutation();
  const toast = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const threshold = rule.effective?.threshold ?? rule.threshold;
  const fires = rule.enabled && rule.currentQty < threshold;

  return (
    <li className={cx('card flex flex-col gap-3 p-4', !rule.enabled && 'opacity-70')}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-paper-2">
          <ProductIcon name={rule.productIcon} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-bold">
            <span className="text-muted">#{rule.id}</span> {rule.productName}
          </p>
          <p className="text-sm text-ink-2">
            {rule.effective && (
              <Badge tone="terra" className="mr-1">
                <Sparkles className="size-3" aria-hidden />
                по прогнозу
              </Badge>
            )}
            Если остаток &lt; <b className="num">{threshold}</b> → заказать{' '}
            <b className="num">{rule.effective?.orderQty ?? rule.orderQty} шт.</b>
            {rule.maxCashPct !== null && (
              <>
                {' '}
                · не больше <b className="num">{rule.maxCashPct}%</b> кассы
              </>
            )}
          </p>
          {rule.effective && (
            <p className="mt-1 text-xs text-muted">
              Прогноз спроса на завтра —{' '}
              <span className="num">{formatUnits(rule.effective.forecast)}</span> шт./день: порог ={' '}
              {ADAPTATION.reorderDays.toLocaleString('ru-RU')} дня, заказ ={' '}
              {ADAPTATION.orderDays.toLocaleString('ru-RU')} дня спроса. Ручные числа (
              {rule.threshold} / {rule.orderQty}) — запасные. Подробнее — в «Аналитике».
            </p>
          )}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-bold">
          <input
            type="checkbox"
            role="switch"
            checked={rule.enabled}
            disabled={mutation.isPending}
            onChange={(e) =>
              mutation.mutate(
                { type: 'update', id: rule.id, patch: { enabled: e.target.checked } },
                { onError: (err) => toast({ tone: 'error', message: err.message }) },
              )
            }
            className="peer sr-only"
          />
          <span
            aria-hidden
            className="relative h-6 w-10 rounded-full bg-line transition peer-checked:bg-bottle peer-focus-visible:outline-2 peer-focus-visible:outline-mustard after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-4"
          />
          <span className="sr-only">Правило включено</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={fires ? 'mustard' : 'neutral'}>
          Сейчас {rule.currentQty} шт.
          {fires ? ' — сработает вечером' : rule.enabled ? '' : ' — выключено'}
        </Badge>
        <Badge tone="bottle">
          <Zap className="size-3" aria-hidden />
          {rule.stats.triggers}{' '}
          {plural(rule.stats.triggers, 'срабатывание', 'срабатывания', 'срабатываний')}
        </Badge>
        <Badge tone="neutral">заказано {rule.stats.unitsOrdered} шт.</Badge>
        {rule.stats.rejected > 0 && <Badge tone="loss">{rule.stats.rejected} отказ.</Badge>}
        {rule.stats.lastDay !== null && (
          <Badge tone="neutral">последний раз: день {rule.stats.lastDay}</Badge>
        )}
      </div>

      {rule.recent.length > 0 && (
        <details className="group rounded-xl bg-paper-2 px-3 py-2">
          <summary className="cursor-pointer text-sm font-bold">Последние действия правила</summary>
          <div className="mt-2">
            <Feed operations={rule.recent} />
          </div>
        </details>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {confirmDelete ? (
          <>
            <span className="self-center text-xs text-ink-2">
              История правила в журнале останется.
            </span>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Отмена
            </Button>
            <Button
              variant="danger"
              icon={Trash2}
              loading={mutation.isPending}
              onClick={() =>
                mutation.mutate(
                  { type: 'delete', id: rule.id },
                  {
                    onSuccess: () => toast({ message: `Правило #${rule.id} удалено` }),
                    onError: (err) => toast({ tone: 'error', message: err.message }),
                  },
                )
              }
            >
              Удалить
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" icon={Trash2} onClick={() => setConfirmDelete(true)}>
              Удалить
            </Button>
            <Button variant="secondary" icon={Pencil} onClick={onEdit}>
              Изменить
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

function RuleForm({
  game,
  storeId,
  stock,
  editing,
  onDone,
}: {
  game: GameView;
  storeId: number;
  stock: StockRow[];
  editing: Editing;
  onDone: () => void;
}) {
  const rule = editing.mode === 'edit' ? editing.rule : null;
  const [productId, setProductId] = useState(
    rule?.productId ??
      (editing.mode === 'create' ? editing.productId : undefined) ??
      stock[0]?.productId ??
      0,
  );
  const [threshold, setThreshold] = useState(rule?.threshold ?? 10);
  const [orderQty, setOrderQty] = useState(rule?.orderQty ?? 30);
  const [limitOn, setLimitOn] = useState(rule ? rule.maxCashPct !== null : true);
  const [pct, setPct] = useState(rule?.maxCashPct ?? 50);
  const [adaptive, setAdaptive] = useState(rule?.adaptive ?? true);
  const mutation = useRuleMutation();
  const toast = useToast();
  const ids = { product: useId(), threshold: useId(), qty: useId(), pct: useId() };

  const store = game.stores.find((s) => s.id === storeId)!;
  const item = stock.find((s) => s.productId === productId);
  const cost = (item?.unitCost ?? 0) * orderQty + game.deliveryFee;
  const valid =
    Number.isInteger(threshold) &&
    threshold >= 1 &&
    Number.isInteger(orderQty) &&
    orderQty >= 1 &&
    (!limitOn || (Number.isInteger(pct) && pct >= 1 && pct <= 100));
  const warnings: string[] = [];
  if (valid && orderQty > store.capacity) {
    warnings.push(`Склад вмещает ${store.capacity} шт. — больше за раз не привезут.`);
  }
  if (valid && orderQty < threshold) {
    warnings.push(
      'Заказ меньше порога: после поставки остаток может остаться ниже порога, и правило сработает снова завтра.',
    );
  }
  if (valid && limitOn && Math.floor((store.cash * pct) / 100) < cost) {
    warnings.push(
      `Сейчас ${pct}% кассы — ${formatMoney(Math.floor((store.cash * pct) / 100))}, а полный заказ стоит ${formatMoney(cost)}: правило закажет меньше.`,
    );
  }

  const submit = () => {
    const maxCashPct = limitOn ? pct : null;
    mutation.mutate(
      rule
        ? { type: 'update', id: rule.id, patch: { threshold, orderQty, maxCashPct, adaptive } }
        : {
            type: 'create',
            rule: { storeId, productId, threshold, orderQty, maxCashPct, adaptive },
          },
      {
        onSuccess: () => {
          toast({ message: rule ? `Правило #${rule.id} сохранено` : 'Правило добавлено' });
          onDone();
        },
      },
    );
  };

  const field =
    'num w-full rounded-xl bg-paper px-3 py-2 text-lg font-bold ring-1 ring-line focus:ring-2 focus:ring-mustard focus:outline-none';

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) submit();
      }}
    >
      <div>
        <label htmlFor={ids.product} className="mb-1 block text-sm font-bold">
          Товар
        </label>
        <select
          id={ids.product}
          value={productId}
          disabled={rule !== null}
          onChange={(e) => setProductId(Number(e.target.value))}
          className="w-full rounded-xl bg-paper px-3 py-2.5 font-semibold ring-1 ring-line disabled:opacity-70"
        >
          {stock.map((s) => (
            <option key={s.productId} value={s.productId}>
              {s.name} — сейчас {s.qty} шт., закупка {formatMoney(s.unitCost)}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={ids.threshold} className="mb-1 block text-sm font-bold">
            Если остаток меньше
          </label>
          <input
            id={ids.threshold}
            type="number"
            min={1}
            value={Number.isNaN(threshold) ? '' : threshold}
            onChange={(e) => setThreshold(e.target.valueAsNumber)}
            className={field}
          />
        </div>
        <div>
          <label htmlFor={ids.qty} className="mb-1 block text-sm font-bold">
            Заказать, шт.
          </label>
          <input
            id={ids.qty}
            type="number"
            min={1}
            value={Number.isNaN(orderQty) ? '' : orderQty}
            onChange={(e) => setOrderQty(e.target.valueAsNumber)}
            className={field}
          />
        </div>
      </div>
      <div className="rounded-xl bg-terra-soft/60 p-3">
        <label className="flex items-center gap-2 text-sm font-bold">
          <input
            type="checkbox"
            checked={adaptive}
            onChange={(e) => setAdaptive(e.target.checked)}
          />
          Порог и заказ — по прогнозу спроса
        </label>
        <p className="mt-1 text-xs text-ink-2">
          Каждый вечер правило берёт порог = {ADAPTATION.reorderDays.toLocaleString('ru-RU')} дня
          прогноза и заказ = {ADAPTATION.orderDays.toLocaleString('ru-RU')} дня прогноза. Прогноз
          учится на продажах и упущенном спросе — см. «Аналитику». Числа ниже останутся запасными:
          ими правило пользуется, если адаптацию выключить.
        </p>
      </div>
      <div className="rounded-xl bg-paper-2 p-3">
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={limitOn} onChange={(e) => setLimitOn(e.target.checked)} />
          Тратить не больше доли кассы
        </label>
        {limitOn && (
          <div className="mt-2 flex items-center gap-2">
            <label htmlFor={ids.pct} className="text-sm">
              Не больше
            </label>
            <input
              id={ids.pct}
              type="number"
              min={1}
              max={100}
              value={Number.isNaN(pct) ? '' : pct}
              onChange={(e) => setPct(e.target.valueAsNumber)}
              className="num w-20 rounded-lg bg-paper px-2 py-1 text-center font-bold ring-1 ring-line"
            />
            <span className="text-sm">% кассы на один заказ</span>
          </div>
        )}
        <p className="mt-2 text-xs text-muted">
          Защищает деньги на аренду и другие товары: правило не опустошит кассу целиком.
        </p>
      </div>
      <p className="text-sm">
        Полный заказ: {orderQty || 0} × {formatMoney(item?.unitCost ?? 0)} + доставка{' '}
        {formatMoney(game.deliveryFee)} = <b className="num">{formatMoney(valid ? cost : 0)}</b>
      </p>
      {warnings.map((w) => (
        <p key={w} className="rounded-xl bg-mustard-soft p-3 text-sm">
          {w}
        </p>
      ))}
      {mutation.error && (
        <p role="alert" className="rounded-xl bg-loss-soft p-3 text-sm font-semibold text-loss">
          {mutation.error.message}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={!valid} loading={mutation.isPending}>
        {valid ? (rule ? 'Сохранить' : 'Добавить правило') : 'Заполните числа: порог и заказ от 1'}
      </Button>
    </form>
  );
}
