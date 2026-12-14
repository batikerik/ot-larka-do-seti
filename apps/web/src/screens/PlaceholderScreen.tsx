import { Bot, ChartLine, Sprout } from 'lucide-react';
import { Empty } from '../components/ui.tsx';

const TEXT = {
  automation: { icon: Bot, title: 'Автоматизация', body: 'Правила автозаказа при низком остатке.' },
  analytics: {
    icon: ChartLine,
    title: 'Аналитика и адаптация',
    body: 'Отчёт за период, графики и прогноз спроса.',
  },
  growth: { icon: Sprout, title: 'Развитие', body: 'Путь от ларька к магазину и сети.' },
} as const;

/** Screens of later milestones. */
export function PlaceholderScreen({ route }: { route: 'automation' | 'analytics' | 'growth' }) {
  const t = TEXT[route];
  return (
    <div className="card">
      <Empty icon={t.icon} title={`${t.title} — в разработке`}>
        {t.body}
      </Empty>
    </div>
  );
}
