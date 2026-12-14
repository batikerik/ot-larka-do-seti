import { DayReportDialog } from './components/DayReportDialog.tsx';
import { KpiBar } from './components/KpiBar.tsx';
import { Layout } from './components/Layout.tsx';
import { ErrorBox, Spinner } from './components/ui.tsx';
import { DayRunnerProvider } from './lib/day-runner.tsx';
import { useGame } from './lib/queries.ts';
import { useRoute } from './lib/router.ts';
import { StoreContext } from './lib/store-context.tsx';
import { AutomationScreen } from './screens/AutomationScreen.tsx';
import { JournalScreen } from './screens/JournalScreen.tsx';
import { PlaceholderScreen } from './screens/PlaceholderScreen.tsx';
import { ReconciliationScreen } from './screens/ReconciliationScreen.tsx';
import { ShopScreen } from './screens/ShopScreen.tsx';
import { StockScreen } from './screens/StockScreen.tsx';

export function App() {
  const [route, navigate] = useRoute();
  const game = useGame();

  if (game.isPending) return <Spinner label="Открываем ларёк…" />;
  if (game.isError) {
    return (
      <div className="mx-auto max-w-lg p-6">
        <ErrorBox error={game.error} onRetry={() => void game.refetch()} />
      </div>
    );
  }

  const storeId = game.data.stores[0]?.id ?? 1;
  return (
    <StoreContext.Provider value={storeId}>
      <DayRunnerProvider>
        <Layout
          route={route}
          onNavigate={navigate}
          top={<KpiBar game={game.data} storeId={storeId} />}
        >
          {route === 'shop' && <ShopScreen game={game.data} />}
          {route === 'stock' && <StockScreen game={game.data} />}
          {route === 'journal' && <JournalScreen game={game.data} />}
          {route === 'reconciliation' && <ReconciliationScreen />}
          {route === 'automation' && <AutomationScreen game={game.data} />}
          {(route === 'analytics' || route === 'growth') && <PlaceholderScreen route={route} />}
        </Layout>
        <DayReportDialog game={game.data} />
      </DayRunnerProvider>
    </StoreContext.Provider>
  );
}
