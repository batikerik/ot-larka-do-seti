import type {
  AdaptationResponse,
  CommandResponse,
  GameView,
  OperationsPage,
  PlayerCommand,
  ReconciliationResponse,
  ReportResponse,
  ProgressResponse,
  OpenStoreInput,
  RuleCreateInput,
  RuleUpdate,
  RuleView,
  StockRow,
} from '@game/domain';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api, toQuery } from './api.ts';
import { emitOperations } from './events.ts';

export const useGame = () =>
  useQuery({ queryKey: ['game'], queryFn: () => api<GameView>('/game') });

export const useStock = (storeId: number) =>
  useQuery({
    queryKey: ['stock', storeId],
    queryFn: () => api<StockRow[]>(`/stores/${storeId}/stock`),
  });

export const useFeed = (storeId?: number) =>
  useQuery({
    queryKey: ['operations', 'feed', storeId],
    queryFn: () => api<OperationsPage>(`/operations${toQuery({ limit: 40, storeId })}`),
  });

export interface JournalFilters {
  search?: string;
  types?: string[];
  sources?: string[];
  storeId?: number;
  productId?: number;
  dayFrom?: number;
  dayTo?: number;
  sort: 'id' | 'day' | 'cashDelta';
  order: 'asc' | 'desc';
}

export const JOURNAL_PAGE = 200;

/** Server-side pages for the virtualised journal table. */
export const useJournal = (filters: JournalFilters) =>
  useInfiniteQuery({
    queryKey: ['operations', 'journal', filters],
    queryFn: ({ pageParam }) =>
      api<OperationsPage>(
        `/operations${toQuery({ ...filters, limit: JOURNAL_PAGE, offset: pageParam })}`,
      ),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.rows.length, 0);
      return loaded < last.totals.count ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
  });

export const useReport = (params: { storeId?: number; dayFrom?: number; dayTo?: number }) =>
  useQuery({
    queryKey: ['report', params],
    queryFn: () => api<ReportResponse>(`/reports${toQuery(params)}`),
    placeholderData: keepPreviousData,
  });

export const useReconciliation = () =>
  useQuery({
    queryKey: ['reconciliation'],
    queryFn: () => api<ReconciliationResponse>('/reconciliation'),
  });

/** Sends a player action; on success every view refetches, so all numbers stay consistent. */
export function useCommand() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (command: PlayerCommand) =>
      api<CommandResponse>('/operations', { method: 'POST', body: command }),
    onSuccess: (data) => {
      qc.setQueryData(['game'], data.game);
      emitOperations(data.operations);
      void qc.invalidateQueries();
    },
  });
}

export function useNewGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (seed?: number) => api<GameView>('/game/new', { method: 'POST', body: { seed } }),
    onSuccess: () => qc.invalidateQueries(),
  });
}

export const useRules = () =>
  useQuery({ queryKey: ['rules'], queryFn: () => api<RuleView[]>('/rules') });

/** Create, change or delete an automation rule; the rule list refetches afterwards. */
export function useRuleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      action:
        | { type: 'create'; rule: RuleCreateInput }
        | { type: 'update'; id: number; patch: RuleUpdate }
        | { type: 'delete'; id: number },
    ): Promise<unknown> =>
      action.type === 'create'
        ? api<RuleView>('/rules', { method: 'POST', body: action.rule })
        : action.type === 'update'
          ? api<RuleView>(`/rules/${action.id}`, { method: 'PATCH', body: action.patch })
          : api<void>(`/rules/${action.id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['rules'] });
      await qc.invalidateQueries({ queryKey: ['adaptation'] });
    },
  });
}

export const useProgress = () =>
  useQuery({ queryKey: ['progress'], queryFn: () => api<ProgressResponse>('/progress') });

/** Stage changes, cashier and new stores change many numbers at once: refetch everything. */
function useGameChange<T>(fn: (input: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries(),
  });
}

export const useAdvanceStage = () =>
  useGameChange(() => api<GameView>('/progress/advance', { method: 'POST' }));

export const useCashier = () =>
  useGameChange((v: { storeId: number; hired: boolean }) =>
    api<GameView>(`/stores/${v.storeId}/cashier`, { method: 'PUT', body: { hired: v.hired } }),
  );

export const useOpenStore = () =>
  useGameChange((input: OpenStoreInput) =>
    api<CommandResponse>('/stores', { method: 'POST', body: input }),
  );

export const useAdaptation = (storeId: number, days: number) =>
  useQuery({
    queryKey: ['adaptation', storeId, days],
    queryFn: () => api<AdaptationResponse>(`/adaptation${toQuery({ storeId, days })}`),
    placeholderData: keepPreviousData,
  });

/** Back to the catalog's demand; the journal stays as it is. */
export const useResetAdaptation = () =>
  useGameChange(() => api<{ reset: number }>('/adaptation/reset', { method: 'POST' }));
