import type { DayReport, GameView } from '@game/domain';
import { Bot, CircleAlert, Clock, PackageX, PiggyBank } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useDayRunner } from '../lib/day-runner.tsx';
import { formatMoney, plural } from '../lib/format.ts';
import { useReport } from '../lib/queries.ts';
import { ActionDialog } from './ActionDialogs.tsx';
import { Modal } from './Modal.tsx';
import { Badge, Button, Money } from './ui.tsx';

/** Shown when a run of days ends: what happened, what was lost, what automation did. */
export function DayReportDialog({ game }: { game: GameView }) {
  const { run, dismiss } = useDayRunner();
  const [deposit, setDeposit] = useState<{ storeId: number; amount: number } | null>(null);
  const open = run.status === 'done';
  const first = run.reports[0]?.day;
  const last = run.reports.at(-1)?.day;

  const title =
    first === undefined
      ? 'День не начался'
      : first === last
        ? `Итоги дня ${first}`
        : `Итоги дней ${first}–${last}`;

  const stop = run.stoppedBy;
  const shortfall = Number(stop?.details?.shortfall ?? 0);
  const stopStore = Number(stop?.details?.storeId ?? game.stores[0]?.id ?? 1);

  return (
    <>
      <Modal open={open} onClose={dismiss} title={title}>
        <div className="flex flex-col gap-4">
          {run.reports.length > 0 && <Totals reports={run.reports} onNavigate={dismiss} />}
          {run.cancelled && (
            <p className="rounded-xl bg-paper-2 p-3 text-sm">
              Вы остановили прокрутку: прошло {run.reports.length} из {run.total} дн., они
              сохранены.
            </p>
          )}
          {stop && (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-2xl bg-loss-soft p-4 text-loss"
            >
              <p className="flex gap-2 font-semibold">
                <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
                {stop.message}
              </p>
              {shortfall > 0 && (
                <Button
                  variant="plum"
                  icon={PiggyBank}
                  onClick={() => setDeposit({ storeId: stopStore, amount: shortfall })}
                  disabled={game.ownerWallet <= 0}
                >
                  {game.ownerWallet > 0
                    ? `Внести из кошелька ${formatMoney(Math.min(shortfall, game.ownerWallet))}`
                    : 'В кошельке владельца пусто'}
                </Button>
              )}
            </div>
          )}
          {run.error && (
            <p role="alert" className="rounded-xl bg-loss-soft p-3 text-sm font-semibold text-loss">
              {run.error.message} Прошедшие дни сохранены.
            </p>
          )}
          <Button variant="primary" onClick={dismiss}>
            Понятно
          </Button>
        </div>
      </Modal>
      <ActionDialog
        kind={deposit ? 'deposit' : null}
        onClose={() => {
          setDeposit(null);
          dismiss();
        }}
        game={game}
        storeId={deposit?.storeId ?? stopStore}
        stock={[]}
        initialAmount={deposit ? Math.min(deposit.amount, game.ownerWallet) : undefined}
      />
    </>
  );
}

function Totals({ reports, onNavigate }: { reports: DayReport[]; onNavigate: () => void }) {
  const first = reports[0]!.day;
  const last = reports.at(-1)!.day;
  const pnl = useReport({ dayFrom: first, dayTo: last }).data?.pnl;
  const stores = reports.flatMap((r) => r.stores);
  const sum = (k: 'customers' | 'served' | 'unitsSold' | 'missedStockout' | 'missedQueue') =>
    stores.reduce((s, x) => s + x[k], 0);
  const automation = stores.flatMap((s) => s.automation);
  const byRule = new Map<
    number,
    { name: string; ordered: number; units: number; failed: number; lastNote: string }
  >();
  for (const a of automation) {
    const r = byRule.get(a.ruleId) ?? {
      name: a.productName,
      ordered: 0,
      units: 0,
      failed: 0,
      lastNote: '',
    };
    if (a.status === 'rejected') r.failed += 1;
    else r.ordered += 1;
    r.units += a.ordered;
    if (a.status !== 'ordered') r.lastNote = a.note;
    byRule.set(a.ruleId, r);
  }
  return (
    <>
      <dl className="grid grid-cols-2 gap-2">
        <Stat label="Выручка" value={<Money value={stores.reduce((s, x) => s + x.revenue, 0)} />} />
        <Stat
          label="Прибыль"
          value={pnl ? <Money value={pnl.profit} signed /> : '…'}
          hint="Выручка − себестоимость проданного − аренда, зарплата, доставка"
        />
        <Stat
          label="Покупатели"
          value={`${sum('served')} из ${sum('customers')}`}
          hint="Обслужено из пришедших"
        />
        <Stat label="Продано" value={`${sum('unitsSold')} шт.`} />
      </dl>

      {(sum('missedStockout') > 0 || sum('missedQueue') > 0) && (
        <ul className="flex flex-col gap-2 text-sm">
          {sum('missedStockout') > 0 && (
            <li className="flex gap-2 rounded-xl bg-mustard-soft p-3">
              <PackageX className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <b className="num">{sum('missedStockout')} шт.</b> не продано — товара не было на
                полке. Заказывайте больше или настройте автозаказ.{' '}
                <a
                  href="#/automation"
                  onClick={onNavigate}
                  className="font-bold text-terra-dark underline"
                >
                  К автоматизации
                </a>
              </span>
            </li>
          )}
          {sum('missedQueue') > 0 && (
            <li className="flex gap-2 rounded-xl bg-mustard-soft p-3">
              <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <b className="num">{sum('missedQueue')} шт.</b> не продано — покупатели не дождались
                очереди: за день вы успеваете обслужить ограниченное число людей.
              </span>
            </li>
          )}
        </ul>
      )}

      {byRule.size > 0 && (
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold">
            <Bot className="size-4" aria-hidden /> Автозаказ
          </h3>
          <ul className="flex flex-col gap-1.5 text-sm">
            {[...byRule.entries()].map(([id, r]) => (
              <li key={id} className="rounded-xl bg-paper-2 px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    #{id} {r.name}
                  </span>
                  <span className="flex gap-1">
                    {r.ordered > 0 && (
                      <Badge tone="bottle">
                        {r.ordered} {plural(r.ordered, 'заказ', 'заказа', 'заказов')} · {r.units}{' '}
                        шт.
                      </Badge>
                    )}
                    {r.failed > 0 && <Badge tone="loss">{r.failed} отказ.</Badge>}
                  </span>
                </div>
                {r.lastNote && <p className="mt-1 text-xs text-ink-2">{r.lastNote}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl bg-paper-2 px-3 py-2" title={hint}>
      <dt className="text-[11px] font-semibold tracking-wide text-ink-2 uppercase">{label}</dt>
      <dd className="num font-display text-lg font-semibold">{value}</dd>
    </div>
  );
}
