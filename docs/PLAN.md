# План проекта

Согласован с автором 2026-12-14 (шаг 0 работы с AI). Полный текст плана и обсуждение — в `docs/ai-history/`.

## Стек

- npm workspaces: `packages/domain` (чистая логика), `apps/api` (Fastify + SQLite), `apps/web` (React + Vite).
- API: Fastify, better-sqlite3, Drizzle ORM, Zod.
- Web: React, TanStack Query / Table / Virtual, Tailwind CSS, Motion, Recharts, lucide-react.
- Тесты: Vitest, fast-check, Playwright.
- Полностью офлайн: никаких внешних API и ключей, шрифты из npm (`@fontsource`).

## Архитектура

- `packages/domain` — правила игры: операции и инварианты, симуляция дня, автоматизация, адаптация, отчёты (P&L, cash flow, сверка), этапы развития, детерминированный ГПСЧ, Zod-контракты API.
- `apps/api` — загружает состояние, вызывает domain, в одной SQL-транзакции пишет операцию, её строки и обновляет кэш остатков и касс. CHECK-ограничения в БД — вторая линия защиты.
- `apps/web` — отображение и ввод; правил игры не содержит.

## Модель данных

`game`, `stores`, `products`, `store_products`, `operations` (append-only), `operation_lines`, `automation_rules`, `adaptation_params`, `adaptation_history`.

Типы операций: `purchase`, `sale`, `sale_missed`, `expense`, `withdrawal`, `deposit`, `transfer`, `upgrade`, `order_rejected`, `price_change`.

## Этапы работы

1. План и каркас
2. Домен + unit/property-тесты
3. API + БД + интеграционные тесты
4. UI ядра
5. Симуляция и автоматизация
6. Этапы развития и сеть
7. Адаптация
8. Полировка, e2e, скриншоты
9. Документация и самопроверка
