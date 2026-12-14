import {
  Bot,
  ChartLine,
  ScrollText,
  ShieldCheck,
  Sprout,
  Store,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Route } from '../lib/router.ts';
import { cx } from './ui.tsx';

export const NAV: { route: Route; label: string; short: string; icon: LucideIcon }[] = [
  { route: 'shop', label: 'Магазин', short: 'Магазин', icon: Store },
  { route: 'stock', label: 'Склад и товары', short: 'Склад', icon: Warehouse },
  { route: 'journal', label: 'Журнал операций', short: 'Журнал', icon: ScrollText },
  { route: 'automation', label: 'Автоматизация', short: 'Авто', icon: Bot },
  { route: 'analytics', label: 'Аналитика', short: 'Анализ', icon: ChartLine },
  { route: 'reconciliation', label: 'Сверка', short: 'Сверка', icon: ShieldCheck },
  { route: 'growth', label: 'Развитие', short: 'Рост', icon: Sprout },
];

export function Layout({
  route,
  onNavigate,
  top,
  children,
}: {
  route: Route;
  onNavigate: (r: Route) => void;
  top: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-1 border-r border-line bg-paper-2/60 p-4 lg:flex">
        <a href="#/shop" className="mb-6 block px-2 pt-2">
          <span className="font-display text-xl leading-tight font-extrabold text-terra">
            От ларька
            <br />
            до сети
          </span>
        </a>
        <nav aria-label="Разделы" className="flex flex-col gap-1">
          {NAV.map(({ route: r, label, icon: Icon }) => (
            <a
              key={r}
              href={`#/${r}`}
              aria-current={route === r ? 'page' : undefined}
              onClick={() => onNavigate(r)}
              className={cx(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition',
                route === r ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-paper-2',
              )}
            >
              <Icon className="size-5" aria-hidden />
              {label}
            </a>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col pb-20 lg:pb-0">
        {top}
        <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-6 sm:py-6">
          {children}
        </main>
      </div>

      <nav
        aria-label="Разделы"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-7 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        {NAV.map(({ route: r, short, icon: Icon }) => (
          <a
            key={r}
            href={`#/${r}`}
            aria-current={route === r ? 'page' : undefined}
            className={cx(
              'flex flex-col items-center gap-0.5 py-2 text-[10px] font-bold',
              route === r ? 'text-terra' : 'text-muted',
            )}
          >
            <Icon className="size-5" aria-hidden />
            {short}
          </a>
        ))}
      </nav>
    </div>
  );
}
