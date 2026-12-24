// The wallet before anyone has signed in. No passkey and no network answer is needed for these.
import { test, expect } from '@playwright/test';
import { WALLET, watchForFaults } from './addresses.mjs';

test.describe('the wallet, signed out', () => {
  test('opens with its name, its marker and the ways in', async ({ page }) => {
    const faults = watchForFaults(page);
    await page.goto('/');

    await expect(page).toHaveTitle('JAYX Wallet');
    await expect(page.getByRole('heading', { name: 'Your wallet. Move freely. Stay sovereign.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Test network. Choose the network' })).toHaveText('TESTNET');
    await expect(page.getByRole('button', { name: 'Create wallet', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Recover with a code', exact: true })).toBeVisible();
    await expect(page.getByLabel('Wallet name (optional)')).toBeVisible();

    expect(faults).toEqual([]);
  });

  test('fits a phone without scrolling sideways', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Create wallet' })).toBeVisible();
    const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wider).toBeLessThanOrEqual(0);
  });

  test('the network chooser names mainnet as coming later and stays on testnet', async ({ page }) => {
    await page.goto('/');
    const marker = page.getByRole('button', { name: 'Test network. Choose the network' });
    await expect(marker).toHaveAttribute('aria-expanded', 'false');

    await marker.click();
    const testnet = page.getByRole('radio', { name: 'Testnet, In use' });
    const mainnet = page.getByRole('radio', { name: 'Mainnet, Coming later' });
    await expect(testnet).toHaveAttribute('aria-checked', 'true');
    await expect(mainnet).toHaveAttribute('aria-checked', 'false');

    await mainnet.click();
    await expect(page.getByText('Mainnet is coming later', { exact: true })).toBeVisible();
    await expect(testnet).toHaveAttribute('aria-checked', 'true');
    await expect(mainnet).toHaveAttribute('aria-checked', 'false');
    await expect(marker).toHaveText('TESTNET');
  });

  test('a typed wallet name keeps letters and digits only, twelve at most', async ({ page }) => {
    await page.goto('/');
    const name = page.getByLabel('Wallet name (optional)');
    await name.fill('Trip 2027! and more');
    await expect(name).toHaveValue('Trip2027andm');
  });

  test('About opens, and the Back button of the browser closes it', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'About', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'About', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Passkey check on the explorer' })).toBeVisible();

    await page.goBack();
    await expect(page.getByRole('button', { name: 'Create wallet' })).toBeVisible();
    await expect(page).toHaveURL(WALLET + '/');
  });

  test('About is still open after a reload', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'About', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'About', exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'About', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Create wallet' })).toBeVisible();
  });

  test('Terms and the Privacy Policy open and close', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('button', { name: 'Terms', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Terms', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    await page.getByRole('button', { name: 'Privacy Policy', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Privacy Policy', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    await expect(page.getByRole('button', { name: 'Create wallet' })).toBeVisible();
  });

  test('inside a frame it shows a notice and no way in', async ({ page }) => {
    // A page of the same address that holds the wallet in a frame, made up for this test.
    await page.route('**/holds-a-frame.html', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Holds a frame</title><iframe src="/" style="width:380px;height:700px;border:0"></iframe>',
    }));
    await page.goto('/holds-a-frame.html');

    const inside = page.frameLocator('iframe');
    await expect(inside.getByRole('heading', { name: 'Open the wallet in its own tab' })).toBeVisible();
    await expect(inside.getByRole('button', { name: 'Create wallet' })).toHaveCount(0);
    await expect(inside.getByRole('button', { name: 'Sign in' })).toHaveCount(0);
  });

  test('follows the dark and the light setting of the device', async ({ browser }) => {
    const grounds = {};
    for (const colorScheme of ['dark', 'light']) {
      const context = await browser.newContext({ colorScheme, viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await page.goto(WALLET + '/');
      await expect(page.getByRole('button', { name: 'Create wallet' })).toBeVisible();
      grounds[colorScheme] = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      await context.close();
    }
    expect(grounds.dark).not.toEqual(grounds.light);
  });
});
