import type { ApiErrorBody, DayReport, RunDaysResponse } from '@game/domain';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { api } from './api.ts';

export interface DayRun {
  status: 'idle' | 'running' | 'done';
  total: number;
  reports: DayReport[];
  /** Why the run stopped early, as explained by the server (e.g. rent not covered). */
  stoppedBy: ApiErrorBody['error'] | null;
  /** A transport or server failure, not a game refusal. */
  error: Error | null;
  cancelled: boolean;
}

interface DayRunner {
  run: DayRun;
  start: (days: number) => void;
  cancel: () => void;
  dismiss: () => void;
}

const IDLE: DayRun = {
  status: 'idle',
  total: 0,
  reports: [],
  stoppedBy: null,
  error: null,
  cancelled: false,
};

const DayRunnerContext = createContext<DayRunner | null>(null);

export function useDayRunner(): DayRunner {
  const ctx = useContext(DayRunnerContext);
  if (!ctx) throw new Error('useDayRunner outside DayRunnerProvider');
  return ctx;
}

/**
 * Runs days through the API in small batches so the player sees progress and can stop.
 * Each server call is atomic per day; stopping keeps the days already simulated.
 */
export function DayRunnerProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [run, setRun] = useState<DayRun>(IDLE);
  const cancelRef = useRef(false);

  const start = useCallback(
    (days: number) => {
      cancelRef.current = false;
      setRun({ ...IDLE, status: 'running', total: days });
      // Up to 7 days go one by one (the player sees each day tick); longer runs in ~15 steps.
      const batch = days <= 7 ? 1 : Math.ceil(days / 15);
      void (async () => {
        let left = days;
        let finished: Partial<DayRun> = {};
        try {
          while (left > 0 && !cancelRef.current) {
            const res = await api<RunDaysResponse>('/days/run', {
              method: 'POST',
              body: { days: Math.min(batch, left) },
            });
            left -= res.reports.length;
            qc.setQueryData(['game'], res.game);
            setRun((r) => ({ ...r, reports: [...r.reports, ...res.reports] }));
            if (res.stoppedBy) {
              finished = { stoppedBy: res.stoppedBy };
              break;
            }
          }
          if (cancelRef.current && left > 0) finished.cancelled = true;
        } catch (e) {
          finished = { error: e instanceof Error ? e : new Error(String(e)) };
        }
        setRun((r) => ({ ...r, ...finished, status: 'done' }));
        void qc.invalidateQueries();
      })();
    },
    [qc],
  );

  const cancel = useCallback(() => {
    cancelRef.current = true;
  }, []);
  const dismiss = useCallback(() => setRun(IDLE), []);

  return (
    <DayRunnerContext.Provider value={{ run, start, cancel, dismiss }}>
      {children}
    </DayRunnerContext.Provider>
  );
}
