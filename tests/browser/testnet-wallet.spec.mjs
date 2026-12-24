// The whole way through, on the real Stellar test network, with a passkey the browser simulates.
//
// @testnet: left out of an ordinary run. It depends on the test network, its faucet and the fees of
// the day, so a failure here can be the network's and not the wallet's. Ask for it by hand:
//   RUN_TESTNET=true npx playwright test          (or the "testnet" box of the workflow)
//
// The wallet is built without a fee sponsor for these tests, so a throwaway key made in the page,
// funded by the test network's faucet, pays the fees. Nothing here has any value.
import { test, expect } from '@playwright/test';
import { DEMO } from './addresses.mjs';

/** A passkey device inside the browser: it keeps keys, and it confirms every request by itself. */
async function simulatePasskeyDevice(page) {
  const session = await page.context().newCDPSession(page);
  await session.send('WebAuthn.enable');
  await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

test.describe('a wallet on the test network @testnet', () => {
  test('create, get test funds, sign out, sign in, and share the address with a site', async ({ page }) => {
    test.setTimeout(300_000);
    const slow = { timeout: 120_000 };
    await simulatePasskeyDevice(page);
    await page.goto('/');

    await test.step('create a wallet with a passkey', async () => {
      const create = page.getByRole('button', { name: 'Create wallet', exact: true });
      await expect(create).toBeEnabled(slow);
      await create.click();
      // The first screen of an open wallet.
      await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible(slow);
      await expect(page.getByRole('button', { name: 'Copy the wallet address' })).toBeVisible();
    });

    await test.step('get test XLM from the faucet', async () => {
      await page.getByRole('button', { name: 'Get test XLM', exact: true }).click();
      await expect(page.getByLabel(/^1,000(\.0+)? XLM$/)).toBeVisible(slow);
    });

    await test.step('the wallet is still open after a reload, with no request to the device', async () => {
      await page.reload();
      await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible(slow);
      await expect(page.getByLabel(/^1,000(\.0+)? XLM$/)).toBeVisible(slow);
    });

    await test.step('a site learns the address only after a press', async () => {
      const site = await page.context().newPage();
      await site.goto(DEMO + '/');
      const opening = site.waitForEvent('popup');
      await site.locator('#connect').click();
      const asked = await opening;

      await expect(asked.getByRole('heading', { name: 'A site asks for your address' })).toBeVisible(slow);
      await expect(asked.getByText(DEMO, { exact: true })).toBeVisible();
      await expect(site.locator('#is-connected')).toBeHidden();

      await asked.getByRole('button', { name: 'Share the address', exact: true }).click();
      await expect(site.locator('#is-connected')).toBeVisible(slow);
      await expect(site.locator('#connected')).toHaveText(/^C[A-Z2-7]{55}$/);
      await site.close();
    });

    await test.step('sign out, then sign in again with the passkey', async () => {
      await page.bringToFront();
      await page.getByRole('button', { name: 'Open the wallet panel' }).click();
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Create wallet', exact: true })).toBeVisible(slow);

      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible(slow);
      await expect(page.getByLabel(/^1,000(\.0+)? XLM$/)).toBeVisible(slow);
    });
  });
});
