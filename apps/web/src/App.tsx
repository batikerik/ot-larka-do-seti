import { formatMoney } from '@game/domain';
import { useEffect, useState } from 'react';

type Health = 'loading' | 'ok' | 'error';

export function App() {
  const [health, setHealth] = useState<Health>('loading');

  useEffect(() => {
    fetch('/api/health')
      .then((r) => setHealth(r.ok ? 'ok' : 'error'))
      .catch(() => setHealth('error'));
  }, []);

  return (
    <main className="mx-auto max-w-xl p-8 font-sans">
      <h1 className="text-2xl font-bold">От ларька до торговой сети</h1>
      <p className="mt-2">Каркас проекта. Стартовый капитал: {formatMoney(2_000_000)}</p>
      <p className="mt-2" data-testid="api-status">
        API: {health === 'loading' ? 'проверяю…' : health === 'ok' ? 'на связи' : 'недоступен'}
      </p>
    </main>
  );
}
