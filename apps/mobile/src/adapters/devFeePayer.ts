// Development fee payer: a throwaway test-network account, made in this browser and funded
// by the public faucet. It pays the network fees so that a new wallet needs no funds.
// Its key never leaves this browser and is worth nothing. A sponsor service replaces it later.
import type { FeePayer } from '@jayx/core';
import { accountExists, addressOf, fundFromFaucet, newSecret, submitHostCall } from './stellar';

const STORAGE_KEY = 'jayx/dev-fee-payer/v1';

export function createDevFeePayer(): FeePayer {
  let ready: Promise<string> | null = null;

  async function ensure(): Promise<string> {
    let secret = globalThis.localStorage.getItem(STORAGE_KEY);
    if (!secret) {
      secret = newSecret();
      globalThis.localStorage.setItem(STORAGE_KEY, secret);
    }
    const address = addressOf(secret);
    if (!(await accountExists(address))) await fundFromFaucet(address);
    return secret;
  }

  function getReady(): Promise<string> {
    if (!ready) {
      const attempt = ensure();
      ready = attempt;
      attempt.catch(() => { if (ready === attempt) ready = null; });
    }
    return ready;
  }

  return {
    kind: 'development',
    prepare: () => getReady().then(() => undefined),
    submit: async (call) => submitHostCall(await getReady(), call),
  };
}
