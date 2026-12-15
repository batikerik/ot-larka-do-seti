import { expect, test, type Page } from '@playwright/test';
import { automateAll, newGame, playToChain, playToShop } from './helpers.ts';

/**
 * `npm run screenshots`: every main screen, wide (1440 px) and narrow (360 px), on deterministic
 * data — seed 42 played by the same strategy as the progression test up to a chain of two
 * stores. Output: docs/screenshots/.
 */
const SCREENS = [
  ['shop', 'Магазин'],
  ['stock', 'Склад и товары'],
  ['journal', 'Журнал операций'],
  ['automation', 'Автоматизация'],
  ['analytics', 'Аналитика'],
  ['reconciliation', 'Сверка'],
  ['growth', 'Развитие'],
] as const;

const VIEWPORTS = [
  { name: 'wide', width: 1440, height: 900 },
  { name: 'narrow', width: 360, height: 780 },
] as const;

const OUT = 'docs/screenshots';

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('status').filter({ hasText: /Загрузка|Пересчитываю/ })).toHaveCount(
    0,
  );
}

test('screenshots of every screen', async ({ page, request }) => {
  test.setTimeout(300_000);
  await newGame(request, 42);
  await playToShop(request);
  await automateAll(request, 1);
  await playToChain(request);

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const [i, [route, title]] of SCREENS.entries()) {
      await page.goto(`/#/${route}`);
      await expect(page).toHaveTitle(new RegExp(title));
      await settle(page);
      const n = String(i + 1).padStart(2, '0');
      await page.screenshot({
        path: `${OUT}/${vp.name}-${n}-${route}.png`,
        animations: 'disabled',
      });
    }
    // The adaptation charts sit below the fold: one more shot of them.
    await page.goto('/#/analytics');
    await settle(page);
    await page.getByRole('heading', { name: 'Почему изменился прогноз' }).waitFor();
    await page.locator('figure').first().scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `${OUT}/${vp.name}-08-analytics-forecast.png`,
      animations: 'disabled',
    });
  }
});
