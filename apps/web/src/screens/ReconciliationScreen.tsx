import type { ReconciliationRowView } from '@game/domain';
import { CircleCheck, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Button, ErrorBox, Spinner, cx } from '../components/ui.tsx';
import { formatMoney, plural } from '../lib/format.ts';
import { useReconciliation } from '../lib/queries.ts';

const SCOPE_LABELS = {
  owner: 'Кошелёк владельца',
  cash: 'Касса',
  qty: 'Остаток, шт.',
  value: 'Стоимость запаса',
} as const;

function show(row: ReconciliationRowView, v: number) {
  return row.scope === 'qty' ? `${v} шт.` : formatMoney(v);
}

/**
 * "Totals must match the operations": every balance is recomputed from the journal with SQL
 * sums and compared to the balance the game shows.
 */
export function ReconciliationScreen() {
  const rec = useReconciliation();

  return (
    <section className="card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h1 className="font-display text-xl font-semibold">Сверка</h1>
          <p className="text-sm text-muted">
            Игра хранит текущие кассу и остатки для скорости, но источник правды — журнал операций.
            Здесь каждый баланс пересчитывается заново как сумма изменений по всем операциям и
            сравнивается с тем, что показывает игра.
          </p>
        </div>
        <Button icon={RefreshCw} onClick={() => void rec.refetch()} loading={rec.isFetching}>
          Пересчитать
        </Button>
      </div>

      {rec.isPending ? (
        <Spinner label="Пересчитываю журнал…" />
      ) : rec.isError ? (
        <ErrorBox error={rec.error} onRetry={() => void rec.refetch()} />
      ) : (
        <>
          <div
            role="status"
            className={cx(
              'mb-4 flex items-center gap-3 rounded-2xl p-4',
              rec.data.ok ? 'bg-bottle-soft text-bottle' : 'bg-loss-soft text-loss',
            )}
          >
            {rec.data.ok ? (
              <CircleCheck className="size-8 shrink-0" aria-hidden />
            ) : (
              <TriangleAlert className="size-8 shrink-0" aria-hidden />
            )}
            <div>
              <p className="font-display font-semibold">
                {rec.data.ok
                  ? `Всё сходится: ${rec.data.rows.length} ${plural(rec.data.rows.length, 'позиция', 'позиции', 'позиций')}`
                  : `Расхождений: ${rec.data.mismatches}`}
              </p>
              <p className="text-sm">
                Проверено {rec.data.operationsChecked}{' '}
                {plural(rec.data.operationsChecked, 'операция', 'операции', 'операций')} журнала.
              </p>
            </div>
          </div>

          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[34rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th scope="col" className="px-3 py-2">
                    Точка
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Что сверяем
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    По журналу
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    В игре
                  </th>
                  <th scope="col" className="px-3 py-2 text-center">
                    Итог
                  </th>
                </tr>
              </thead>
              <tbody>
                {rec.data.rows.map((r) => (
                  <tr
                    key={`${r.scope}-${r.storeId}-${r.productId}`}
                    className={cx('border-b border-line/60', !r.ok && 'bg-loss-soft')}
                  >
                    <td className="px-3 py-1.5 text-ink-2">{r.storeName ?? '—'}</td>
                    <td className="px-3 py-1.5">
                      <span className="font-semibold">{SCOPE_LABELS[r.scope]}</span>
                      {r.productName && <span className="text-muted"> · {r.productName}</span>}
                    </td>
                    <td className="num px-3 py-1.5 text-right">{show(r, r.journal)}</td>
                    <td className="num px-3 py-1.5 text-right">{show(r, r.current)}</td>
                    <td className="px-3 py-1.5 text-center">
                      {r.ok ? (
                        <span className="font-bold text-bottle" aria-label="сходится">
                          ✔
                        </span>
                      ) : (
                        <span className="font-bold text-loss">
                          {r.current - r.journal > 0 ? '+' : ''}
                          {r.scope === 'qty'
                            ? r.current - r.journal
                            : formatMoney(r.current - r.journal)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex items-start gap-2 text-xs text-muted">
            <ShieldCheck className="size-4 shrink-0" aria-hidden />
            Касса = сумма изменений кассы по операциям точки (журнал начинается со стартового
            капитала). Остаток и стоимость запаса = суммы изменений по строкам операций.
            Отрицательный баланс тоже считается расхождением.
          </p>
        </>
      )}
    </section>
  );
}
