# От ларька до торговой сети

Тестовое задание Full-Stack: игра про развитие бизнеса от ларька до торговой сети.

> Работа в процессе. Полный README появится на этапе документации; план — в [docs/PLAN.md](docs/PLAN.md), решения — в [docs/DECISIONS.md](docs/DECISIONS.md).

## Быстрый старт

Требования: Node.js 20+.

```bash
npm install
npm run dev
```

Веб: http://localhost:5173, API: http://127.0.0.1:3001 (порт API меняется переменной `API_PORT`).

`npm run check` — типы, линт, форматирование и тесты.

`npm run e2e` — сквозной тест основного сценария в браузере (Playwright), `npm run screenshots` — скриншоты всех экранов в `docs/screenshots/` (1440 и 360 px). Оба поднимают свои серверы на портах 3101 и 4181 с отдельной базой `test-results/e2e.db` и используют установленный Google Chrome; без него: `npx playwright install chromium`, затем запуск с `PW_CHANNEL=chromium`.
