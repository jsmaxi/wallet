// A person's own addresses for the network the wallet is on: where it reads from, and the name it
// signs for. Left empty, everything is as built in.
//
// What is typed here is checked as text only: is it an address that can be used at all. Whether the
// service behind an address is honest cannot be checked from here, and the screen says so. Before
// anything is kept, the app asks each address which network it serves and compares the answer.
import type { NetworkConfig } from './index.ts';

/** Longest address taken, in characters. */
export const ENDPOINT_MAX = 300;
/** Longest network name taken, in characters. */
export const PASSPHRASE_MAX = 100;
/** The main network's name. This build is for test networks and never signs for this one. */
export const PUBLIC_NETWORK_PASSPHRASE = 'Public Global Stellar Network ; September 2015';

/** What a person has set. A part that is missing is as built in. */
export type NetworkSettings = { rpcUrl?: string; horizonUrl?: string; passphrase?: string };
export type NetworkField = keyof NetworkSettings;

export type EndpointProblem = 'empty' | 'too-long' | 'not-an-address' | 'not-https' | 'sign-in' | 'has-query';

export type EndpointCheck =
  /** `url` is the address as it is kept and used. `local`: it is on the person's own computer. */
  | { ok: true; url: string; host: string; local: boolean }
  | { ok: false; problem: EndpointProblem; message: string };

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
// What may follow the site's name: visible plain characters only. No spaces, no control characters.
const REST = /^[\x21-\x7E]*$/;
/** The names a person's own computer answers to. Only these may be reached without https. */
const LOCAL: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];

const noEndpoint = (problem: EndpointProblem, message: string): EndpointCheck => ({ ok: false, problem, message });

/**
 * Reads a typed address of a network service. It must be written out in full, with https:// in
 * front. Plain http:// is taken only for the person's own computer. Refused: an address with a
 * sign-in name before the site's name, a site name with letters outside plain a to z, anything
 * with spaces, and a part after a # sign. `query`: whether a part after a question mark may stay,
 * as some services carry an access key there.
 */
export function checkEndpoint(text: unknown, options: { query?: boolean } = {}): EndpointCheck {
  const typed = typeof text === 'string' ? text.trim() : '';
  if (typed.length === 0) return noEndpoint('empty', 'Enter the address.');
  if (typed.length > ENDPOINT_MAX) return noEndpoint('too-long', `An address has at most ${ENDPOINT_MAX} characters.`);
  const scheme = /^(https?):\/\//i.exec(typed);
  if (!scheme) return noEndpoint('not-an-address', 'Write the address out in full. It starts with https://');
  const secure = (scheme[1] as string).toLowerCase() === 'https';
  const after = typed.slice(scheme[0].length);

  const end = after.search(/[/?#]/);
  const place = end === -1 ? after : after.slice(0, end);
  const rest = end === -1 ? '' : after.slice(end);
  if (place.includes('@')) return noEndpoint('sign-in', 'This address has a name in front of the site, before an @ sign. Such addresses are used to pass one site off as another, so it was not taken.');
  const port = /:(\d{1,5})$/.exec(place);
  if (port && (Number(port[1]) < 1 || Number(port[1]) > 65_535)) return noEndpoint('not-an-address', 'The port number in this address is not one that exists.');
  const host = (port ? place.slice(0, port.index) : place).toLowerCase();
  const local = LOCAL.includes(host);
  if (!local) {
    const labels = host.split('.');
    const last = labels[labels.length - 1] ?? '';
    if (/[^\x00-\x7F]/.test(host)) {
      return noEndpoint('not-an-address', 'The site\'s name has letters outside plain a to z. Look-alike letters are a common trick, so it was not taken.');
    }
    if (host.length > 253 || labels.length < 2 || !labels.every((label) => LABEL.test(label)) || !/^[a-z]{2,}$/.test(last)) {
      return noEndpoint('not-an-address', 'This does not read as a site\'s name, such as rpc.example.com.');
    }
  }
  if (!secure && !local) return noEndpoint('not-https', 'Only addresses that start with https:// can be used. Plain http:// is taken for this computer alone (localhost).');
  if (!REST.test(rest)) return noEndpoint('not-an-address', 'An address has no spaces and only plain characters.');
  if (rest.includes('#')) return noEndpoint('not-an-address', 'Leave out the part from the # sign on.');

  const mark = rest.indexOf('?');
  const query = mark === -1 ? '' : rest.slice(mark);
  if (query !== '' && !options.query) return noEndpoint('has-query', 'Leave out the part from the question mark on. This address is used as the start of longer ones.');
  // Without a slash at its end, so that longer addresses can be built on it.
  const path = (mark === -1 ? rest : rest.slice(0, mark)).replace(/\/+$/, '');
  return { ok: true, url: `${secure ? 'https' : 'http'}://${host}${port ? `:${port[1]}` : ''}${path}${query === '?' ? '' : query}`, host, local };
}

export type PassphraseProblem = 'empty' | 'too-long' | 'characters' | 'public-network';

export type PassphraseCheck =
  | { ok: true; passphrase: string }
  | { ok: false; problem: PassphraseProblem; message: string };

/**
 * Reads a typed network name (its passphrase). Every character counts: the network is told apart
 * by exactly this text. The main network's name is refused.
 */
export function checkPassphrase(text: unknown): PassphraseCheck {
  const typed = typeof text === 'string' ? text.trim() : '';
  const no = (problem: PassphraseProblem, message: string): PassphraseCheck => ({ ok: false, problem, message });
  if (typed.length === 0) return no('empty', 'Enter the network passphrase.');
  if (typed.length > PASSPHRASE_MAX) return no('too-long', `A network passphrase has at most ${PASSPHRASE_MAX} characters.`);
  if (!/^[\x20-\x7E]+$/.test(typed)) return no('characters', 'A network passphrase has only plain letters, digits, spaces and signs.');
  if (typed === PUBLIC_NETWORK_PASSPHRASE) {
    return no('public-network', 'That is the main network, where money is real. This build works on test networks only. Mainnet is coming later.');
  }
  return { ok: true, passphrase: typed };
}

/**
 * Reads kept settings back. Storage can be edited by hand, so each part is checked like typed text
 * and a part that does not pass is left out: the wallet then uses what is built in for it.
 */
export function readNetworkSettings(saved: unknown): NetworkSettings {
  if (saved === null || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const { rpcUrl, horizonUrl, passphrase } = saved as { rpcUrl?: unknown; horizonUrl?: unknown; passphrase?: unknown };
  const settings: NetworkSettings = {};
  const rpc = checkEndpoint(rpcUrl, { query: true });
  if (rpc.ok) settings.rpcUrl = rpc.url;
  const horizon = checkEndpoint(horizonUrl);
  if (horizon.ok) settings.horizonUrl = horizon.url;
  const name = checkPassphrase(passphrase);
  if (name.ok) settings.passphrase = name.passphrase;
  return settings;
}

export type TypedNetworkSettings = { rpcUrl: string; horizonUrl: string; passphrase: string };

export type NetworkSettingsCheck =
  | { ok: true; settings: NetworkSettings }
  | { ok: false; field: NetworkField; message: string };

/**
 * Reads the three fields of the settings screen. An empty field means "as built in". So does a
 * field that holds exactly what is built in: nothing is kept for it. The first field that cannot
 * be used is named.
 */
export function checkNetworkSettings(typed: TypedNetworkSettings, base: NetworkConfig): NetworkSettingsCheck {
  const settings: NetworkSettings = {};
  const filled = (text: unknown): text is string => typeof text === 'string' && text.trim() !== '';
  if (filled(typed.rpcUrl)) {
    const rpc = checkEndpoint(typed.rpcUrl, { query: true });
    if (!rpc.ok) return { ok: false, field: 'rpcUrl', message: rpc.message };
    if (rpc.url !== base.rpcUrl) settings.rpcUrl = rpc.url;
  }
  if (filled(typed.horizonUrl)) {
    const horizon = checkEndpoint(typed.horizonUrl);
    if (!horizon.ok) return { ok: false, field: 'horizonUrl', message: horizon.message };
    if (horizon.url !== base.horizonUrl) settings.horizonUrl = horizon.url;
  }
  if (filled(typed.passphrase)) {
    const name = checkPassphrase(typed.passphrase);
    if (!name.ok) return { ok: false, field: 'passphrase', message: name.message };
    if (name.passphrase !== base.passphrase) settings.passphrase = name.passphrase;
  }
  return { ok: true, settings };
}

/** The network as the wallet uses it: what is built in, with the person's own parts in place of theirs. */
export function withNetworkSettings(base: NetworkConfig, settings: NetworkSettings): NetworkConfig {
  return {
    ...base,
    rpcUrl: settings.rpcUrl ?? base.rpcUrl,
    horizonUrl: settings.horizonUrl ?? base.horizonUrl,
    passphrase: settings.passphrase ?? base.passphrase,
  };
}

export type CustomParts = { rpcUrl: boolean; horizonUrl: boolean; passphrase: boolean; any: boolean };

/** Which parts differ from what is built in. */
export function customParts(base: NetworkConfig, settings: NetworkSettings): CustomParts {
  const rpcUrl = settings.rpcUrl !== undefined && settings.rpcUrl !== base.rpcUrl;
  const horizonUrl = settings.horizonUrl !== undefined && settings.horizonUrl !== base.horizonUrl;
  const passphrase = settings.passphrase !== undefined && settings.passphrase !== base.passphrase;
  return { rpcUrl, horizonUrl, passphrase, any: rpcUrl || horizonUrl || passphrase };
}

/**
 * Which addresses must say which network they serve before the settings are kept, and the name
 * they must answer with. A changed address is asked. With a changed network name both are asked,
 * the built-in ones too, since those serve the built-in network and would not match.
 */
export function whatToConfirm(base: NetworkConfig, settings: NetworkSettings): { rpc: boolean; horizon: boolean; passphrase: string } {
  const custom = customParts(base, settings);
  return {
    rpc: custom.rpcUrl || custom.passphrase,
    horizon: custom.horizonUrl || custom.passphrase,
    passphrase: settings.passphrase ?? base.passphrase,
  };
}
