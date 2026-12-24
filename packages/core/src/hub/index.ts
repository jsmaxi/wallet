// A person's own links to other projects' sites, kept beside the wallet's built-in list of them.
//
// A link here is text the person typed, and nothing more. It is not looked up, not checked against
// any list and not vouched for. So the rules below only make sure of two things: that a saved link
// is a plain https address whose site name is shown as it is, and that it cannot be dressed up to
// look like another site. What is behind the link is the person's own judgement.
//
// The address is read by hand: this package uses no platform parts, and a hand-made reader accepts
// only the few forms it knows.

/** The most characters the name of a link can have. */
export const HUB_NAME_MAX = 24;
/** The most characters a link can have. */
export const HUB_LINK_MAX = 300;
/** The most links a person can add, over all groups. */
export const HUB_LINKS_MAX = 40;

/** A link as it is kept: its group, the person's name for it, the whole address and the site's name. */
export type OwnHubLink = { group: string; name: string; url: string; host: string };

// Letters, digits and single spaces between words, like the name of a contact: a name must not be
// able to look like an address or carry signs that read as part of one.
const NAME = /^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/;

export type HubNameCheck =
  | { ok: true; name: string }
  | { ok: false; problem: 'empty' | 'too-long' | 'characters'; message: string };

/** Whether this text can be the name of a link. Spaces at the start and the end are not part of it. */
export function checkHubName(text: unknown): HubNameCheck {
  const name = typeof text === 'string' ? text.trim() : '';
  if (name.length === 0) return { ok: false, problem: 'empty', message: 'Give the link a name.' };
  if (name.length > HUB_NAME_MAX) return { ok: false, problem: 'too-long', message: `A name has at most ${HUB_NAME_MAX} characters.` };
  if (!NAME.test(name)) return { ok: false, problem: 'characters', message: 'A name is made of letters, digits and single spaces between words.' };
  return { ok: true, name };
}

/** What a name field holds after typing or pasting: the characters a name can have, up to the longest name. */
export function typeHubName(text: string): string {
  return text.replace(/[^A-Za-z0-9 ]/g, '').replace(/ +/g, ' ').replace(/^ /, '').slice(0, HUB_NAME_MAX);
}

export type HubLinkProblem = 'empty' | 'too-long' | 'not-https' | 'sign-in' | 'site-name' | 'not-a-link';

export type HubLinkCheck =
  | { ok: true; url: string; host: string }
  | { ok: false; problem: HubLinkProblem; message: string };

// One part of a site's name: plain letters, digits and hyphens, not starting or ending with a hyphen.
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
// What may follow the site's name: visible plain characters only. No spaces, no control characters.
const REST = /^[\x21-\x7E]*$/;

const refuse = (problem: HubLinkProblem, message: string): HubLinkCheck => ({ ok: false, problem, message });

/**
 * Reads a typed or pasted link. A link without "https://" in front gets it. Refused: anything that
 * is not https, an address with a sign-in name in front of the site's name (the old trick of
 * "known-site.com@other-site.com"), a site name with letters outside plain a to z (look-alike
 * letters), a bare number address, and anything with spaces in it.
 */
export function checkHubLink(text: unknown): HubLinkCheck {
  const typed = typeof text === 'string' ? text.trim() : '';
  if (typed.length === 0) return refuse('empty', 'Enter the link.');
  if (typed.length > HUB_LINK_MAX) return refuse('too-long', `A link has at most ${HUB_LINK_MAX} characters.`);
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(typed);
  let after: string;
  if (/^https:\/\//i.test(typed)) after = typed.slice(8);
  else if (/^http:\/\//i.test(typed)) return refuse('not-https', 'Only links that start with https:// can be saved.');
  // "site.com:8443/page" has a colon too, so a scheme is only what is not followed by a port number.
  else if (scheme && !/^[^/?#]*:\d+([/?#]|$)/.test(typed)) return refuse('not-a-link', 'This is not a link to a site. A link starts with https://');
  else after = typed;

  const end = after.search(/[/?#]/);
  const place = end === -1 ? after : after.slice(0, end);
  const rest = end === -1 ? '' : after.slice(end);
  if (place.includes('@')) return refuse('sign-in', 'This link has a name in front of the site, before an @ sign. Such links are used to pass one site off as another, so it was not saved.');
  const port = /:(\d{1,5})$/.exec(place);
  const host = (port ? place.slice(0, port.index) : place).toLowerCase();
  const labels = host.split('.');
  const last = labels[labels.length - 1] ?? '';
  if (/[^\x00-\x7F]/.test(host)) {
    return refuse('site-name', 'The site\'s name has letters outside plain a to z. Look-alike letters are a common trick, so it was not saved.');
  }
  if (host.length > 253 || labels.length < 2 || !labels.every((label) => LABEL.test(label)) || !/^[a-z]{2,}$/.test(last)) {
    return refuse('site-name', 'This does not read as a site\'s name, such as app.example.com.');
  }
  if (!REST.test(rest)) return refuse('not-a-link', 'A link has no spaces and only plain characters.');
  const url = `https://${host}${port ? `:${port[1]}` : ''}${rest === '' ? '/' : rest}`;
  // The link is kept in this full form, which can be longer than what was typed. It has to pass again when it is read back.
  if (url.length > HUB_LINK_MAX) return refuse('too-long', `A link has at most ${HUB_LINK_MAX} characters.`);
  return { ok: true, url, host };
}

export type HubProblem = 'group' | 'name' | 'link' | 'name-taken' | 'link-taken' | 'full';

export type HubResult =
  | { ok: true; link: OwnHubLink }
  | { ok: false; problem: HubProblem; message: string };

export interface Hub {
  /** The person's own links, in the order they were added. The same list object until something changes. */
  getState(): readonly OwnHubLink[];
  subscribe(listener: () => void): () => void;
  add(group: string, name: string, link: string): HubResult;
  /** Removes one link from a group. False when it was not there. */
  remove(group: string, url: string): boolean;
}

/**
 * Reads a saved list back. Storage can be edited by hand, so every entry is checked like typed
 * text, and what does not pass is left out: an unknown group, a bad name, a bad link, a second
 * entry for a name or a link in one group, anything past the longest list.
 */
export function readOwnHubLinks(saved: unknown, groups: readonly string[]): OwnHubLink[] {
  if (!Array.isArray(saved)) return [];
  const list: OwnHubLink[] = [];
  for (const entry of saved) {
    if (list.length >= HUB_LINKS_MAX) break;
    if (entry === null || typeof entry !== 'object') continue;
    const { group, name, url } = entry as { group?: unknown; name?: unknown; url?: unknown };
    if (typeof group !== 'string' || !groups.includes(group)) continue;
    const named = checkHubName(name);
    const link = checkHubLink(url);
    if (!named.ok || !link.ok) continue;
    const key = named.name.toLowerCase();
    if (list.some((other) => other.group === group && (other.url === link.url || other.name.toLowerCase() === key))) continue;
    list.push({ group, name: named.name, url: link.url, host: link.host });
  }
  return list;
}

export interface HubOptions {
  /** The groups a link can be put in. */
  groups: readonly string[];
  /** What was saved before, as `onSave` got it. Checked entry by entry. */
  saved?: unknown;
  /** Called with the whole list after every change: group, name and address of each link, nothing else. */
  onSave?: (list: { group: string; name: string; url: string }[]) => void;
}

export function createHub(options: HubOptions): Hub {
  let list: readonly OwnHubLink[] = readOwnHubLinks(options.saved, options.groups);
  const listeners = new Set<() => void>();

  const set = (next: OwnHubLink[]): void => {
    list = next;
    try {
      options.onSave?.(list.map(({ group, name, url }) => ({ group, name, url })));
    } catch { /* shown, not kept */ }
    for (const listener of [...listeners]) listener();
  };

  return {
    getState: () => list,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    add(group, name, link) {
      if (!options.groups.includes(group)) return { ok: false, problem: 'group', message: 'This is not one of the groups.' };
      const named = checkHubName(name);
      if (!named.ok) return { ok: false, problem: 'name', message: named.message };
      const read = checkHubLink(link);
      if (!read.ok) return { ok: false, problem: 'link', message: read.message };
      const here = list.filter((other) => other.group === group);
      const same = here.find((other) => other.url === read.url);
      if (same) return { ok: false, problem: 'link-taken', message: `This link is already here as ${same.name}.` };
      const key = named.name.toLowerCase();
      if (here.some((other) => other.name.toLowerCase() === key)) {
        return { ok: false, problem: 'name-taken', message: 'Another link here has this name.' };
      }
      if (list.length >= HUB_LINKS_MAX) {
        return { ok: false, problem: 'full', message: `You can add at most ${HUB_LINKS_MAX} links. Remove one first.` };
      }
      const added: OwnHubLink = { group, name: named.name, url: read.url, host: read.host };
      set([...list, added]);
      return { ok: true, link: added };
    },
    remove(group, url) {
      const old = list.find((other) => other.group === group && other.url === url);
      if (!old) return false;
      set(list.filter((other) => other !== old));
      return true;
    },
  };
}
