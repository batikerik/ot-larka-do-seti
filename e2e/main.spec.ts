import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { api, automateAll, newGame, playToShop, tile } from './helpers.ts';

/** "19 200" → /^19\s200\s₽$/: money is formatted with non-breaking spaces. */
const rub = (amount: string) => new RegExp(`^${amount.replace(/ /g, '\\s')}\\s₽$`);

const dialog = (page: Page) => page.getByRole('dialog');

/**
 * The reviewer's checklist from the assignment, in the browser: a delivery and a sale change
 * stock and cash, the owner's money stays apart, a rule is set up, a large run of days
 * reconciles, the business grows and the demand model changes behaviour.
 */
test('main scenario: stall → delivery, sale, owner money → rule → 30 days → reconcile', async ({
  page,
  request,
}) => {
  await newGame(request, 42);
  await page.goto('/#/shop');

  await test.step('start: 20 000 ₽ in the till, nothing in the wallet', async () => {
    await expect(tile(page, 'Касса магазина')).toHaveText(rub('20 000'));
    await expect(tile(page, 'Кошелёк владельца')).toHaveText(rub('0'));
  });

  await test.step('a delivery adds stock and takes cash: 20 × 25 ₽ + 300 ₽ delivery', async () => {
    await page.getByRole('button', { name: 'Заказать товар' }).click();
    await dialog(page).getByText('Вода 0,5 л').click();
    await dialog(page).getByLabel('Количество, шт.').fill('20');
    await expect(dialog(page).getByText('Итого к оплате')).toBeVisible();
    await dialog(page)
      .getByRole('button', { name: /Заказать за 800/ })
      .click();
    await expect(dialog(page)).toBeHidden();
    await expect(tile(page, 'Касса магазина')).toHaveText(rub('19 200'));
    await expect(page.getByText(/Поставка принята: Вода 0,5 л × 20/)).toBeVisible();
  });

  await test.step('a sale takes stock and adds cash: 2 × 45 ₽', async () => {
    await page.getByRole('button', { name: 'Продать', exact: true }).click();
    await dialog(page).getByText('Вода 0,5 л').click();
    await dialog(page).getByLabel('Количество, шт.').fill('2');
    await dialog(page)
      .getByRole('button', { name: /Продать за 90/ })
      .click();
    await expect(tile(page, 'Касса магазина')).toHaveText(rub('19 290'));
  });

  await test.step('the stock table shows 18 bottles left', async () => {
    await page.getByRole('link', { name: 'Склад и товары' }).first().click();
    const row = page.getByRole('row', { name: /Вода 0,5 л/ });
    await expect(row.getByRole('cell').nth(1)).toHaveText(/^18\sшт\.$/);
  });

  await test.step('the owner takes 1 000 ₽: the wallet is shown apart from the till', async () => {
    await page.getByRole('link', { name: 'Магазин' }).first().click();
    await page.getByRole('button', { name: 'Деньги владельца' }).click();
    await dialog(page).getByLabel('Сумма, ₽').fill('1000');
    await dialog(page).getByRole('button', { name: 'Забрать из кассы' }).click();
    await expect(tile(page, 'Касса магазина')).toHaveText(rub('18 290'));
    await expect(tile(page, 'Кошелёк владельца')).toHaveText(rub('1 000'));
  });

  // capital + purchase + its delivery expense + sale + withdrawal
  await test.step('the journal has every operation so far: 5 of them', async () => {
    await page.getByRole('link', { name: 'Журнал операций' }).first().click();
    await expect(page.getByLabel('Итог по отфильтрованным операциям')).toContainText('5 операций');
  });

  await test.step('the journal downloads as CSV with the same operations', async () => {
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Скачать журнал (CSV)' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('journal-day-1.csv');
    const text = readFileSync(await file.path(), 'utf8');
    const rows = text
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split('\r\n');
    expect(rows[0]).toMatch(/^№ операции;День;Точка;Тип;/);
    // Capital, purchase (one product), delivery, sale, withdrawal: one row each.
    expect(rows.slice(1).map((r) => r.split(';')[3])).toEqual([
      'Стартовый капитал',
      'Поставка',
      'Расход',
      'Продажа',
      'Вывод владельцу',
    ]);
  });

  await test.step('grow to a shop (played through the API) and add a rule in the UI', async () => {
    await playToShop(request);
    // The game moved on outside this page: a hash change alone would keep the cached state.
    await page.goto('/#/automation');
    await page.reload();
    await page.getByRole('button', { name: 'Новое правило' }).click();
    await expect(dialog(page).getByLabel('Порог и заказ — по прогнозу спроса')).toBeChecked();
    await dialog(page).getByRole('button', { name: 'Добавить правило' }).click();
    await expect(page.getByText('Правило добавлено')).toBeVisible();
    await expect(page.getByText('по прогнозу').first()).toBeVisible();
    await automateAll(request, 1); // the remaining products, so the shop runs on its own
  });

  await test.step('30 days in one run, then the totals reconcile with the journal', async () => {
    await page.reload();
    await page.getByRole('button', { name: 'Прокрутить несколько дней' }).click();
    await dialog(page).getByRole('button', { name: '30 дней' }).click();
    await dialog(page).getByRole('button', { name: 'Прокрутить 30 дней' }).click();
    const report = page.getByRole('dialog', { name: /^Итоги дней/ });
    await expect(report).toBeVisible({ timeout: 60_000 });
    await expect(report.getByRole('alert')).toHaveCount(0); // no stop: rent was always paid
    await report.getByRole('button', { name: 'Понятно' }).click();

    await page.getByRole('link', { name: 'Сверка' }).first().click();
    await expect(page.getByRole('status').filter({ hasText: 'Всё сходится' })).toBeVisible();
    const ops = await api<{ totals: { count: number } }>(request, 'GET', '/operations?limit=1');
    expect(ops.totals.count).toBeGreaterThan(3000);
  });

  await test.step('a new screen opens at its top, not where the last one was scrolled', async () => {
    await page.mouse.wheel(0, 3000);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.getByRole('link', { name: 'Журнал операций' }).first().click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });

  await test.step('growth shows the next stage and what is missing', async () => {
    await page.getByRole('link', { name: 'Развитие' }).first().click();
    await expect(page.getByText('Торговая сеть').first()).toBeVisible();
  });

  await test.step('analytics: the model learned and explains why the forecast moved', async () => {
    await page.getByRole('link', { name: 'Аналитика' }).first().click();
    await expect(page.getByRole('heading', { name: 'Почему изменился прогноз' })).toBeVisible();
    const a = await api<{ products: { coef: number; days: number }[] }>(
      request,
      'GET',
      '/adaptation?storeId=1',
    );
    expect(a.products.every((p) => p.days > 0)).toBe(true);
    expect(a.products.some((p) => Math.abs(p.coef - 1) > 0.1)).toBe(true);

    // Reset: the model is back at the catalogue, the journal untouched.
    const before = await api<{ totals: { count: number } }>(request, 'GET', '/operations?limit=1');
    await page.getByRole('button', { name: 'Сбросить адаптацию' }).click();
    await dialog(page).getByRole('button', { name: 'Сбросить', exact: true }).click();
    await expect(page.getByText('Адаптация сброшена')).toBeVisible();
    await expect(page.getByText(/ещё нет данных/)).toBeVisible();
    const after = await api<{ totals: { count: number } }>(request, 'GET', '/operations?limit=1');
    expect(after.totals.count).toBe(before.totals.count);
  });
});

test('a broken screen shows a message instead of a blank page', async ({ page, request }) => {
  await newGame(request, 42);
  // Break one API answer the analytics screen relies on.
  await page.route('**/api/adaptation**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"products":null}' }),
  );
  await page.goto('/#/analytics');
  await expect(page.getByRole('alert')).toContainText('Этот экран не смог отрисоваться');
  // The rest of the app still works.
  await page.getByRole('link', { name: 'Сверка' }).first().click();
  await expect(page.getByRole('status').filter({ hasText: 'Всё сходится' })).toBeVisible();
});

test('a new game starts over from a stall after confirmation', async ({ page, request }) => {
  await newGame(request, 42);
  // Some progress to lose: the owner took 5 000 ₽.
  await api(request, 'POST', '/operations', {
    type: 'withdrawal',
    storeId: 1,
    amount: 500_000,
  });
  await page.goto('/#/growth');
  await page.reload();
  await expect(tile(page, 'Касса магазина')).toHaveText(rub('15 000'));

  await page.getByRole('button', { name: 'Начать новую игру' }).click();
  await dialog(page).getByLabel('Зерно случайности').fill('7');
  await dialog(page).getByRole('button', { name: 'Начать заново' }).click();
  await expect(page.getByText('Новая игра начата, зерно 7')).toBeVisible();
  await expect(page).toHaveURL(/#\/shop$/);
  await expect(tile(page, 'Касса магазина')).toHaveText(rub('20 000'));
  await expect(tile(page, 'Кошелёк владельца')).toHaveText(rub('0'));
  const g = await api<{ seed: number; day: number }>(request, 'GET', '/game');
  expect(g).toMatchObject({ seed: 7, day: 1 });
});
