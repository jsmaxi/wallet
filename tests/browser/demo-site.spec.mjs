// The demo site, and the first real meeting of the two: the site opens the wallet in a second window.
// Nothing here needs a passkey. The wallet in the second window is signed out, so the answer is a refusal.
import { test, expect } from '@playwright/test';
import { DEMO, WALLET, watchForFaults } from './addresses.mjs';

test.describe('the demo site', () => {
  test('opens with its name, its marker and the wallet it was set up with', async ({ page }) => {
    const faults = watchForFaults(page);
    await page.goto(DEMO + '/');

    await expect(page).toHaveTitle('JAYX dapp demo');
    await expect(page.locator('.brand')).toHaveText('JAYX DAPP DEMO');
    await expect(page.locator('.badge')).toHaveText('TESTNET');
    await expect(page.locator('#connect')).toHaveText('Connect a wallet');
    await expect(page.locator('#connect')).toBeEnabled();
    await expect(page.locator('#where')).toHaveText(`The wallet this page opens: ${WALLET}`);
    await expect(page.locator('#is-connected')).toBeHidden();

    expect(faults).toEqual([]);
  });

  test('says in the open when a link points it at another wallet', async ({ page }) => {
    await page.goto(DEMO + '/?wallet=https://wallet.example');
    await expect(page.locator('#where')).toHaveText('The wallet this page opens: https://wallet.example');
  });

  test('keeps the chosen theme over a reload', async ({ page }) => {
    await page.goto(DEMO + '/');
    const root = page.locator('html');
    const button = page.locator('#theme');
    await expect(root).toHaveAttribute('data-theme', 'light');
    await expect(button).toHaveAttribute('aria-label', 'Switch to the dark theme');

    await button.click();
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await expect(button).toHaveAttribute('aria-label', 'Switch to the light theme');

    await page.reload();
    await expect(root).toHaveAttribute('data-theme', 'dark');
  });

  test('the bar at the lower edge changes the example', async ({ page }) => {
    await page.goto(DEMO + '/');
    await expect(page.locator('section[data-view="permissions"]')).toBeVisible();
    await expect(page.locator('section[data-view="swap"]')).toBeHidden();

    await page.locator('nav.bar a[data-go="swap"]').click();
    await expect(page).toHaveURL(/#swap$/);
    await expect(page.locator('section[data-view="swap"]')).toBeVisible();
    await expect(page.locator('section[data-view="permissions"]')).toBeHidden();

    await page.locator('nav.bar a[data-go="permissions"]').click();
    await expect(page.locator('section[data-view="permissions"]')).toBeVisible();
  });

  test('fits a phone without scrolling sideways', async ({ page }) => {
    await page.goto(DEMO + '/');
    await expect(page.locator('#connect')).toBeVisible();
    const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wider).toBeLessThanOrEqual(0);
  });
});

test.describe('the site asks the wallet in a second window', () => {
  test('the wallet names the site, and a refusal tells the site nothing', async ({ page }) => {
    await page.goto(DEMO + '/');
    await expect(page.locator('#where')).toHaveText(`The wallet this page opens: ${WALLET}`);

    const opening = page.waitForEvent('popup');
    await page.locator('#connect').click();
    const wallet = await opening;

    // The window is the wallet's own address, and the wallet says who asked from what the browser reports.
    await expect(wallet).toHaveURL(new RegExp('^' + WALLET.replaceAll('.', '\\.') + '/'));
    await expect(wallet.getByText('A site is waiting for an answer', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(wallet.getByText(DEMO, { exact: true })).toBeVisible();
    // While the window is open the site waits and offers no second request.
    await expect(page.locator('#connect')).toBeDisabled();

    await wallet.getByRole('button', { name: 'Refuse and close', exact: true }).click();

    await expect(page.locator('#connect-note')).toContainText('Not connected.', { timeout: 20_000 });
    await expect(page.locator('#connect')).toBeEnabled();
    await expect(page.locator('#connect')).toHaveText('Connect a wallet');
    await expect(page.locator('#is-connected')).toBeHidden();
  });

  test('closing the window without an answer counts as no', async ({ page }) => {
    await page.goto(DEMO + '/');
    const opening = page.waitForEvent('popup');
    await page.locator('#connect').click();
    const wallet = await opening;
    await expect(wallet.getByText('A site is waiting for an answer', { exact: true })).toBeVisible({ timeout: 20_000 });

    await wallet.close();

    await expect(page.locator('#connect-note')).toContainText('Not connected.', { timeout: 20_000 });
    await expect(page.locator('#connect')).toBeEnabled();
  });
});
