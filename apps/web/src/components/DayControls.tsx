import type { GameView } from '@game/domain';
import { FastForward, Play, Square, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { useDayRunner } from '../lib/day-runner.tsx';
import { formatMoney, plural } from '../lib/format.ts';
import { Modal } from './Modal.tsx';
import { Button, cx } from './ui.tsx';

const PRESETS = [3, 7, 14, 30];

/**
 * "Next day" and "run several days" — in the header, so they are reachable from every screen.
 * While days run, the same place shows progress and a Stop button.
 */
export function DayControls({ game }: { game: GameView }) {
  const { run, start, cancel } = useDayRunner();
  const [askDays, setAskDays] = useState(false);
  const morningCosts = game.stores.reduce((s, x) => s + x.dailyCosts, 0);
  const short = game.stores.filter((s) => s.cash < s.dailyCosts);

  if (run.status === 'running') {
    const done = run.reports.length;
    const pct = Math.round((done / run.total) * 100);
    return (
      <div className="flex min-w-[14rem] flex-1 items-center gap-3 rounded-xl bg-ink px-3 py-1.5 text-paper sm:flex-none">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold" aria-live="polite">
            {run.total === 1 ? 'Идёт день…' : `Прошло ${done} из ${run.total} дн.`}
          </p>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={run.total}
            aria-valuenow={done}
            aria-label="Прогресс симуляции"
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper/20"
          >
            <div className="h-full bg-mustard transition-[width]" style={{ width: `${pct}%` }} />
          </div>
        </div>
        {run.total > 1 && (
          <button
            type="button"
            onClick={cancel}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold hover:bg-paper/10"
          >
            <Square className="size-3.5" aria-hidden />
            Стоп
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-stretch gap-1 sm:flex-none">
      <Button
        variant="primary"
        icon={short.length ? TriangleAlert : Play}
        onClick={() => start(1)}
        className="flex-1 sm:flex-none"
        title={`Утром спишется аренда и зарплата: ${formatMoney(morningCosts)}. Днём придут покупатели, вечером сработают правила автозаказа.`}
      >
        Следующий день
      </Button>
      <Button
        variant="secondary"
        icon={FastForward}
        onClick={() => setAskDays(true)}
        aria-label="Прокрутить несколько дней"
        title="Прокрутить несколько дней"
        className="px-3"
      />
      <RunDaysDialog
        open={askDays}
        onClose={() => setAskDays(false)}
        morningCosts={morningCosts}
        onRun={(days) => {
          setAskDays(false);
          start(days);
        }}
      />
    </div>
  );
}

function RunDaysDialog({
  open,
  onClose,
  morningCosts,
  onRun,
}: {
  open: boolean;
  onClose: () => void;
  morningCosts: number;
  onRun: (days: number) => void;
}) {
  const [days, setDays] = useState(7);
  const inputId = useId();
  const valid = Number.isInteger(days) && days >= 1 && days <= 365;
  return (
    <Modal open={open} onClose={onClose} title="Прокрутить дни">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onRun(days);
        }}
      >
        <p className="text-sm text-ink-2">
          Каждый день: утром аренда и зарплата ({formatMoney(morningCosts)}), днём покупатели,
          вечером правила автозаказа. Сами вы в это время ничего не продаёте и не заказываете — без
          автоматизации полки быстро опустеют.
        </p>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setDays(n)}
              aria-pressed={days === n}
              className={cx(
                'rounded-full px-3 py-1.5 text-sm font-bold ring-1',
                days === n ? 'bg-ink text-paper ring-ink' : 'bg-card ring-line hover:bg-paper-2',
              )}
            >
              {n} {plural(n, 'день', 'дня', 'дней')}
            </button>
          ))}
        </div>
        <div>
          <label htmlFor={inputId} className="mb-1 block text-sm font-bold">
            Сколько дней (1–365)
          </label>
          <input
            id={inputId}
            type="number"
            min={1}
            max={365}
            value={Number.isNaN(days) ? '' : days}
            onChange={(e) => setDays(e.target.valueAsNumber)}
            className="num w-full rounded-xl bg-paper-2 px-3 py-2.5 text-lg font-bold ring-1 ring-line focus:ring-terra"
          />
        </div>
        <p className="text-xs text-muted">
          Симуляцию можно остановить в любой момент: прошедшие дни сохранятся. Если в какой-то день
          не хватит денег на аренду, прокрутка остановится и покажет, сколько внести.
        </p>
        <Button type="submit" variant="primary" icon={FastForward} disabled={!valid}>
          {valid
            ? `Прокрутить ${days} ${plural(days, 'день', 'дня', 'дней')}`
            : 'Укажите от 1 до 365'}
        </Button>
      </form>
    </Modal>
  );
}
