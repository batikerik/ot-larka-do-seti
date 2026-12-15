import { useState } from 'react';
import { DayReportDialog } from './components/DayReportDialog.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { KpiBar } from './components/KpiBar.tsx';
import { Layout } from './components/Layout.tsx';
import { ErrorBox, Spinner } from './components/ui.tsx';
import { DayRunnerProvider } from './lib/day-runner.tsx';
import { useGame } from './lib/queries.ts';
import { useRoute } from './lib/router.ts';
import { StoreContext } from './lib/store-context.tsx';
import { AnalyticsScreen } from './screens/AnalyticsScreen.tsx';
import { AutomationScreen } from './screens/AutomationScreen.tsx';
import { GrowthScreen } from './screens/GrowthScreen.tsx';
import { JournalScreen } from './screens/JournalScreen.tsx';

import { ReconciliationScreen } from './screens/ReconciliationScreen.tsx';
import { ShopScreen } from './screens/ShopScreen.tsx';
import { StockScreen } from './screens/StockScreen.tsx';

export function App() {
  const [route, navigate] = useRoute();
  const game = useGame();
  const [selected, setSelected] = useState<number | null>(null);

  if (game.isPending) return <Spinner label="Открываем ларёк…" />;
  if (game.isError) {
    return (
      <div className="mx-auto max-w-lg p-6">
        <ErrorBox error={game.error} onRetry={() => void game.refetch()} />
      </div>
    );
  }

  const storeId = game.data.stores.some((s) => s.id === selected)
    ? selected!
    : (game.data.stores[0]?.id ?? 1);
  return (
    <StoreContext.Provider value={{ storeId, setStoreId: setSelected }}>
      <DayRunnerProvider>
        <Layout
          route={route}
          onNavigate={navigate}
          top={<KpiBar game={game.data} storeId={storeId} />}
        >
          <ErrorBoundary key={route}>
            {route === 'shop' && <ShopScreen game={game.data} />}
            {route === 'stock' && <StockScreen game={game.data} />}
            {route === 'journal' && <JournalScreen game={game.data} />}
            {route === 'reconciliation' && <ReconciliationScreen />}
            {route === 'automation' && <AutomationScreen game={game.data} />}
            {route === 'growth' && <GrowthScreen game={game.data} />}
            {route === 'analytics' && <AnalyticsScreen game={game.data} />}
          </ErrorBoundary>
        </Layout>
        <DayReportDialog game={game.data} />
      </DayRunnerProvider>
    </StoreContext.Provider>
  );
}
