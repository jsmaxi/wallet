// The network as this browser uses it: what is built in, with the person's own addresses and
// network name in place of the built-in ones where they set any. Kept in the browser, per browser.
//
// Read once, when the app starts. Everything that talks to the network takes its address and the
// name it signs for from NETWORK below, so a change is in use everywhere after the page is loaded
// again, and nowhere before.
import { TESTNET, checkEndpoint, customParts, readNetworkSettings, whatToConfirm, withNetworkSettings } from '@jayx/core';
import type { CustomParts, NetworkConfig, NetworkSettings } from '@jayx/core';

const KEY = 'jayx/network/v1';
const ANSWER_WAIT_MS = 10_000;

/** What is kept right now. This may be newer than what the app is using. */
export function keptNetworkSettings(): NetworkSettings {
  try {
    return readNetworkSettings(JSON.parse(globalThis.localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}

/** The settings the app started with. */
export const NETWORK_SETTINGS: NetworkSettings = keptNetworkSettings();
/** The network in use. */
export const NETWORK: NetworkConfig = withNetworkSettings(TESTNET, NETWORK_SETTINGS);
/** Which parts of it are the person's own. */
export const NETWORK_OWN: CustomParts = customParts(TESTNET, NETWORK_SETTINGS);

/** The site's name in an address, for the screen. An address may carry an access key, so it is never shown whole. */
export function siteOf(address: string): string {
  const read = checkEndpoint(address, { query: true });
  return read.ok ? read.host : 'an address that cannot be read';
}

/** Keeps the settings, or removes what was kept when there is nothing to keep. False when the browser refused. */
export function keepNetworkSettings(settings: NetworkSettings): boolean {
  try {
    if (Object.keys(settings).length === 0) globalThis.localStorage.removeItem(KEY);
    else globalThis.localStorage.setItem(KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export type NetworkAnswer =
  | { ok: true }
  | { ok: false; where: 'rpc' | 'horizon'; message: string };

async function answerOf(address: string, init: { method: string; headers?: Record<string, string>; body?: string }): Promise<unknown> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_WAIT_MS);
  try {
    const response = await fetch(address, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal });
    if (!response.ok) throw new Error(`status ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/** A network name as an address gave it, cut down to what can be shown. */
const shown = (name: unknown): string => String(name).replace(/[^\x20-\x7E]/g, '?').slice(0, 80);

/**
 * Asks each changed address which network it serves, before anything is kept. An address that does
 * not answer, answers like something else, or serves another network is not taken. This says
 * nothing about whether its answers can be trusted later.
 */
export async function confirmNetwork(settings: NetworkSettings): Promise<NetworkAnswer> {
  const asked = whatToConfirm(TESTNET, settings);
  const network = withNetworkSettings(TESTNET, settings);
  if (asked.rpc) {
    let answer: unknown;
    try {
      answer = await answerOf(network.rpcUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getNetwork' }),
      });
    } catch {
      return { ok: false, where: 'rpc', message: 'The RPC address did not answer. It may be mistyped or switched off, or it may not take requests from this site.' };
    }
    const name = (answer as { result?: { passphrase?: unknown } } | null)?.result?.passphrase;
    if (typeof name !== 'string') return { ok: false, where: 'rpc', message: 'The RPC address answered, but not as a Stellar RPC service does.' };
    if (name !== asked.passphrase) return { ok: false, where: 'rpc', message: `The RPC address serves another network: "${shown(name)}".` };
  }
  if (asked.horizon) {
    let answer: unknown;
    try {
      answer = await answerOf(`${network.horizonUrl}/`, { method: 'GET' });
    } catch {
      return { ok: false, where: 'horizon', message: 'The Horizon address did not answer. It may be mistyped or switched off, or it may not take requests from this site.' };
    }
    const name = (answer as { network_passphrase?: unknown } | null)?.network_passphrase;
    if (typeof name !== 'string') return { ok: false, where: 'horizon', message: 'The Horizon address answered, but not as a Horizon service does.' };
    if (name !== asked.passphrase) return { ok: false, where: 'horizon', message: `The Horizon address serves another network: "${shown(name)}".` };
  }
  return { ok: true };
}
