import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUB_LINKS_MAX, HUB_LINK_MAX, HUB_NAME_MAX, checkHubLink, checkHubName, createHub, readOwnHubLinks, typeHubName } from './index.ts';

const GROUPS = ['swap', 'loans'];

test('a name is letters, digits and single spaces', () => {
  assert.deepEqual(checkHubName('  My Pool 2 '), { ok: true, name: 'My Pool 2' });
  assert.equal(checkHubName('').ok, false);
  assert.equal(checkHubName('a'.repeat(HUB_NAME_MAX + 1)).ok, false);
  const signs = checkHubName('app.example.com');
  assert.equal(signs.ok === false && signs.problem, 'characters');
  assert.equal(typeHubName('My  Pool!! 2'), 'My Pool 2');
  assert.equal(typeHubName('x'.repeat(60)).length, HUB_NAME_MAX);
});

test('a plain https link is kept, with the site name in small letters', () => {
  assert.deepEqual(checkHubLink(' https://App.Example.com/pools?x=1#top '), { ok: true, url: 'https://app.example.com/pools?x=1#top', host: 'app.example.com' });
  assert.deepEqual(checkHubLink('https://example.com'), { ok: true, url: 'https://example.com/', host: 'example.com' });
  assert.deepEqual(checkHubLink('HTTPS://example.com:8443/a'), { ok: true, url: 'https://example.com:8443/a', host: 'example.com' });
});

test('a link without https:// in front gets it', () => {
  assert.deepEqual(checkHubLink('app.example.com/pools'), { ok: true, url: 'https://app.example.com/pools', host: 'app.example.com' });
  assert.deepEqual(checkHubLink('example.com:8443/a'), { ok: true, url: 'https://example.com:8443/a', host: 'example.com' });
});

test('anything that is not https is refused', () => {
  const plain = checkHubLink('http://example.com/');
  assert.equal(plain.ok === false && plain.problem, 'not-https');
  for (const other of ['javascript:alert(1)', 'data:text/html,hello', 'ftp://example.com/', 'mailto:someone@example.com', 'file:///c:/x']) {
    const read = checkHubLink(other);
    assert.equal(read.ok, false, other);
  }
});

test('a name in front of the site is refused', () => {
  const read = checkHubLink('https://known-site.com@other-site.com/');
  assert.equal(read.ok === false && read.problem, 'sign-in');
  const noScheme = checkHubLink('known-site.com@other-site.com');
  assert.equal(noScheme.ok === false && noScheme.problem, 'sign-in');
  // An @ after the site's name is part of the page's address and is fine.
  assert.equal(checkHubLink('https://example.com/@someone').ok, true);
});

test('look-alike letters and bare numbers are not a site name', () => {
  const lookAlike = checkHubLink('https://exаmple.com/'); // the second a is Cyrillic
  assert.equal(lookAlike.ok === false && lookAlike.problem, 'site-name');
  for (const bad of ['https://192.168.1.1/', 'https://localhost/', 'https://-a.com/', 'https://a..com/', 'https:///path', 'https://example.c/']) {
    const read = checkHubLink(bad);
    assert.equal(read.ok === false && read.problem, 'site-name', bad);
  }
});

test('spaces, empty text and very long links are refused', () => {
  const spaced = checkHubLink('https://example.com/a b');
  assert.equal(spaced.ok === false && spaced.problem, 'not-a-link');
  const empty = checkHubLink('   ');
  assert.equal(empty.ok === false && empty.problem, 'empty');
  const long = checkHubLink(`https://example.com/${'a'.repeat(HUB_LINK_MAX)}`);
  assert.equal(long.ok === false && long.problem, 'too-long');
  assert.equal(checkHubLink(null).ok, false);
});

test('links are added to a group, saved and told to listeners', () => {
  const saves: unknown[] = [];
  let told = 0;
  const hub = createHub({ groups: GROUPS, onSave: (list) => saves.push(list) });
  hub.subscribe(() => { told += 1; });
  const added = hub.add('swap', 'My Pool', 'app.example.com/pools');
  assert.deepEqual(added, { ok: true, link: { group: 'swap', name: 'My Pool', url: 'https://app.example.com/pools', host: 'app.example.com' } });
  assert.deepEqual(saves, [[{ group: 'swap', name: 'My Pool', url: 'https://app.example.com/pools' }]]);
  assert.equal(told, 1);
  assert.equal(hub.getState().length, 1);
});

test('a group has each name and each link once, another group may repeat them', () => {
  const hub = createHub({ groups: GROUPS });
  assert.equal(hub.add('swap', 'One', 'https://example.com/').ok, true);
  const sameLink = hub.add('swap', 'Two', 'example.com');
  assert.equal(sameLink.ok === false && sameLink.problem, 'link-taken');
  const sameName = hub.add('swap', 'one', 'https://example.org/');
  assert.equal(sameName.ok === false && sameName.problem, 'name-taken');
  assert.equal(hub.add('loans', 'One', 'https://example.com/').ok, true);
  const noGroup = hub.add('other', 'Three', 'https://example.net/');
  assert.equal(noGroup.ok === false && noGroup.problem, 'group');
  const badLink = hub.add('swap', 'Four', 'http://example.net/');
  assert.equal(badLink.ok === false && badLink.problem, 'link');
  const badName = hub.add('swap', 'a/b', 'https://example.net/');
  assert.equal(badName.ok === false && badName.problem, 'name');
});

test('a link is removed from its own group only', () => {
  const hub = createHub({ groups: GROUPS });
  hub.add('swap', 'One', 'https://example.com/');
  hub.add('loans', 'One', 'https://example.com/');
  assert.equal(hub.remove('swap', 'https://example.org/'), false);
  assert.equal(hub.remove('swap', 'https://example.com/'), true);
  assert.deepEqual(hub.getState().map((link) => link.group), ['loans']);
});

test('the list has a longest length', () => {
  const hub = createHub({ groups: GROUPS });
  for (let at = 0; at < HUB_LINKS_MAX; at += 1) assert.equal(hub.add('swap', `Site ${at}`, `https://example.com/${at}`).ok, true);
  const more = hub.add('loans', 'One more', 'https://example.org/');
  assert.equal(more.ok === false && more.problem, 'full');
});

test('a saved list is checked entry by entry', () => {
  const saved = [
    { group: 'swap', name: 'Good', url: 'https://example.com/' },
    { group: 'swap', name: 'Good', url: 'https://example.org/' },           // the name again
    { group: 'swap', name: 'Again', url: 'https://example.com' },            // the link again
    { group: 'gone', name: 'No group', url: 'https://example.com/' },
    { group: 'loans', name: 'Script', url: 'javascript:alert(1)' },
    { group: 'loans', name: 'Trick', url: 'https://known.com@other.com/' },
    { group: 'loans', name: 'Fine', url: 'https://example.net/app' },
    'text', null, 7,
  ];
  assert.deepEqual(readOwnHubLinks(saved, GROUPS), [
    { group: 'swap', name: 'Good', url: 'https://example.com/', host: 'example.com' },
    { group: 'loans', name: 'Fine', url: 'https://example.net/app', host: 'example.net' },
  ]);
  assert.deepEqual(readOwnHubLinks('nothing', GROUPS), []);
  assert.deepEqual(createHub({ groups: GROUPS, saved }).getState().length, 2);
});

// ---------------------------------------------------------------------------------------------
// More cases: names at their limits, the odd forms of a link, which refusal comes first, what a
// refused call leaves behind, a saved list that is read back.
// ---------------------------------------------------------------------------------------------

const linkProblem = (text: unknown) => { const read = checkHubLink(text); return read.ok ? 'ok' : read.problem; };
const linkUrl = (text: unknown) => { const read = checkHubLink(text); return read.ok ? read.url : read.problem; };

test('hub name: the longest name, one more, and what is not text', () => {
  const problem = (text: unknown) => { const check = checkHubName(text); return check.ok ? 'ok' : check.problem; };
  assert.equal(problem('a'.repeat(HUB_NAME_MAX)), 'ok');
  assert.equal(problem(` ${'a'.repeat(HUB_NAME_MAX)} `), 'ok');
  assert.equal(problem('a'.repeat(HUB_NAME_MAX + 1)), 'too-long');
  assert.equal(problem('!'.repeat(HUB_NAME_MAX + 1)), 'too-long');
  assert.equal(problem('!'.repeat(HUB_NAME_MAX)), 'characters');
  assert.equal(problem('   '), 'empty');
  for (const value of [null, undefined, 7, ['Pool'], { name: 'Pool' }]) assert.equal(problem(value), 'empty');
  for (const name of ['My  Pool', 'My-Pool', 'My_Pool', 'https://x', 'P\u043eol', 'Pool\tA', '@pool', 'Pool!']) assert.equal(problem(name), 'characters', name);
  assert.equal(HUB_NAME_MAX, 24);
});

test('hub name field: keeps what a name can have, one space at the end, nothing in front', () => {
  assert.equal(typeHubName('My Pool '), 'My Pool ');
  assert.equal(typeHubName('  My Pool'), 'My Pool');
  assert.equal(typeHubName('app.example.com'), 'appexamplecom');
  assert.equal(typeHubName('Pool\tA\nB'), 'PoolAB');
  assert.equal(typeHubName('   '), '');
  assert.equal(typeHubName(`${'?'.repeat(40)}Pool`), 'Pool');
  for (const text of ['My Pool ', ' a  b ', 'x'.repeat(60), '!!', '']) {
    const held = typeHubName(text);
    assert.equal(typeHubName(held), held, JSON.stringify(text));
    assert.ok(held.trim() === '' || checkHubName(held).ok, JSON.stringify(text));
  }
});

test('hub link: the page, the question and the mark after the site name are kept as typed', () => {
  assert.equal(linkUrl('https://Example.com/Pools/USDC?Pair=A&x=%20#Top'), 'https://example.com/Pools/USDC?Pair=A&x=%20#Top');
  assert.equal(linkUrl('https://example.com?next=a@b'), 'https://example.com?next=a@b');
  assert.equal(linkUrl('example.com#top'), 'https://example.com#top');
  assert.equal(linkUrl('example.com/'), 'https://example.com/');
  assert.equal(linkUrl('hTtPs://EXAMPLE.COM'), 'https://example.com/');
  assert.equal(linkUrl('https://example.com//double//slash'), 'https://example.com//double//slash');
  assert.equal(linkUrl('https://a.b.c.d.example.co.uk'), 'https://a.b.c.d.example.co.uk/');
  assert.equal(linkUrl('https://my-app.example.com/a-b_c~d'), 'https://my-app.example.com/a-b_c~d');
  assert.equal(linkUrl('https://1example.com/'), 'https://1example.com/');
});

test('hub link: a port is digits after the site name, with or without https:// in front', () => {
  assert.deepEqual(checkHubLink('https://example.com:8443'), { ok: true, url: 'https://example.com:8443/', host: 'example.com' });
  assert.deepEqual(checkHubLink('Example.com:8443?x=1'), { ok: true, url: 'https://example.com:8443?x=1', host: 'example.com' });
  assert.equal(linkProblem('https://example.com:/'), 'site-name');
  assert.equal(linkProblem('https://example.com:84a3/'), 'site-name');
  assert.equal(linkProblem('https://example.com:123456/'), 'site-name');
  assert.equal(linkProblem('https://example.com:80:90/'), 'site-name');
  assert.equal(linkProblem('example.com:'), 'not-a-link');
});

test('hub link: other ways of writing an address are refused, whatever their letters', () => {
  assert.equal(linkProblem('HTTP://example.com'), 'not-https');
  assert.equal(linkProblem('Http://example.com/page'), 'not-https');
  for (const other of ['https:example.com', 'https:/example.com', 'JAVASCRIPT:alert(1)', 'javascript://example.com/%0Aalert(1)', 'data:text/html,x', 'web+stellar:pay?destination=x', 'blob:https://example.com/1', 'view-source:https://example.com']) {
    assert.equal(linkProblem(other), 'not-a-link', other);
  }
  // Forms that are refused for the site name they would have.
  for (const other of ['//example.com', 'https://https://example.com', 'https://[::1]/', 'https://example', 'https://.com', 'https://example.com./', 'https://exa mple.com/', 'https://exa_mple.com/', 'https://example.c0m/', 'https://example.123/', 'tel:5551234', 'mailto:5']) {
    assert.equal(linkProblem(other), 'site-name', other);
  }
});

test('hub link: a name before an @ is refused in every disguise, an @ later in the link is not', () => {
  for (const trick of [
    'https://known-site.com:443@other-site.com/', 'https://user:pass@example.com/', 'https://@example.com/',
    'https://known-site.com%2F@other-site.com', 'https://known-site.com\\@other-site.com/', 'known-site.com@other-site.com/page',
  ]) {
    assert.equal(linkProblem(trick), 'sign-in', trick);
  }
  assert.equal(linkProblem('https://example.com/a?b=c@d#e@f'), 'ok');
  assert.equal(linkProblem('https://example.com#@x'), 'ok');
  // Refused one way or another: it never becomes a link.
  assert.equal(checkHubLink('a.io:80@evil.com').ok, false);
});

test('hub link: every part of a site name is plain, and no longer than a name on the network can be', () => {
  assert.equal(linkProblem(`https://${'a'.repeat(63)}.com/`), 'ok');
  assert.equal(linkProblem(`https://${'a'.repeat(64)}.com/`), 'site-name');
  assert.equal(linkProblem('https://a-.com/'), 'site-name');
  assert.equal(linkProblem('https://a.-b.com/'), 'site-name');
  assert.equal(linkProblem('https://a--b.com/'), 'ok');
  // 253 characters in all is the longest name, 254 is one too many.
  const label = 'a'.repeat(49);
  const longest = `${Array.from({ length: 5 }, () => label).join('.')}.com`;                // 5 * 49 + 4 dots + ".com" = 253
  assert.equal(longest.length, 253);
  assert.equal(linkProblem(`https://${longest}/`), 'ok');
  assert.equal(linkProblem(`https://a${longest}/`), 'site-name');
  // Letters that are not plain are refused with the warning about look-alikes, wherever they stand.
  for (const name of ['ex\u0430mple.com', 'example.\u0441om', '\u00e9xample.com', 'example\u3002com', '\u200bexample.com']) {
    const read = checkHubLink(`https://${name}/`);
    assert.equal(read.ok === false && read.problem, 'site-name', name);
    assert.match(read.ok === false ? read.message : '', /look-alike/i, name);
  }
});

test('hub link: after the site name only visible plain characters pass', () => {
  for (const rest of ['/a b', '/a\tb', '/a\nb', '/caf\u00e9', '/\u200b', '/a\u0000b', '?q=\u4f60', '#a\u00a0b']) {
    assert.equal(linkProblem(`https://example.com${rest}`), 'not-a-link', JSON.stringify(rest));
  }
  assert.equal(linkProblem('https://example.com/!$&\'()*+,;=:@[]{}|^`~%"<>\\'), 'ok');
});

test('hub link: the longest link that is typed in full, one more, and what is not text', () => {
  const exact = `https://example.com/${'a'.repeat(HUB_LINK_MAX - 20)}`;
  assert.equal(exact.length, HUB_LINK_MAX);
  assert.deepEqual(checkHubLink(exact), { ok: true, url: exact, host: 'example.com' });
  assert.equal(linkProblem(`${exact}a`), 'too-long');
  // Spaces around a link are not counted.
  assert.equal(linkProblem(`   ${exact}   `), 'ok');
  for (const value of [undefined, 7, ['https://example.com'], { url: 'https://example.com' }]) assert.equal(linkProblem(value), 'empty');
  assert.equal(HUB_LINK_MAX, 300);
});

test('hub link: a link that passed passes again unchanged, so what is saved reads back the same', () => {
  for (const typed of ['App.Example.com/pools', 'https://EXAMPLE.com', 'example.com:8443', ' https://example.com/a?b#c ', 'example.com?x=1']) {
    const first = checkHubLink(typed);
    assert.ok(first.ok, typed);
    assert.deepEqual(checkHubLink(first.url), first, typed);
  }
});

test('hub link: every refusal comes with words for the screen', () => {
  const said = new Map<string, string>();
  for (const text of ['', `https://example.com/${'a'.repeat(HUB_LINK_MAX)}`, 'http://example.com', 'https://a@b.com', 'https://localhost', 'ftp://example.com', 'https://example.com/a b']) {
    const read = checkHubLink(text);
    assert.ok(!read.ok && read.message.length > 10, text);
    said.set(read.problem, read.message);
  }
  assert.deepEqual([...said.keys()].sort(), ['empty', 'not-a-link', 'not-https', 'sign-in', 'site-name', 'too-long']);
});

test('hub: what is kept is the tidy name and the link in its one spelling', () => {
  const hub = createHub({ groups: GROUPS });
  const added = hub.add('swap', '  My Pool ', ' HTTPS://App.Example.com ');
  assert.deepEqual(added, { ok: true, link: { group: 'swap', name: 'My Pool', url: 'https://app.example.com/', host: 'app.example.com' } });
  // The same link in other spellings, and the same name with other case and spaces, are taken.
  for (const again of ['app.example.com', 'https://APP.example.com/', ' app.example.com/ ']) {
    const result = hub.add('swap', 'Other', again);
    assert.equal(result.ok === false && result.problem, 'link-taken', again);
    assert.equal(result.ok === false && result.message, 'This link is already here as My Pool.');
  }
  const named = hub.add('swap', ' my pool', 'https://example.org/');
  assert.equal(named.ok === false && named.problem, 'name-taken');
  // Another page of the same site is another link.
  assert.equal(hub.add('swap', 'Other', 'app.example.com/pools').ok, true);
  assert.equal(hub.add('swap', 'Third', 'app.example.com/Pools').ok, true);
});

test('hub: of several things wrong, the group is named first, then the name, then the link, then what is taken', () => {
  const hub = createHub({ groups: GROUPS });
  hub.add('swap', 'One', 'https://example.com/');
  const problem = (group: string, name: string, link: string) => { const result = hub.add(group, name, link); return result.ok ? 'ok' : result.problem; };
  assert.equal(problem('other', '', 'nonsense'), 'group');
  assert.equal(problem('', 'Two', 'https://example.org/'), 'group');
  assert.equal(problem('Swap', 'Two', 'https://example.org/'), 'group');     // a group is its exact name
  assert.equal(problem('swap', '', 'nonsense'), 'name');
  assert.equal(problem('swap', 'One', 'nonsense'), 'link');
  assert.equal(problem('swap', 'One', 'https://example.com/'), 'link-taken');
  assert.equal(hub.getState().length, 1);
});

test('hub: a call that changes nothing saves nothing, tells nobody and keeps the same list object', () => {
  let saved = 0;
  let told = 0;
  const hub = createHub({ groups: GROUPS, saved: [{ group: 'swap', name: 'One', url: 'https://example.com/' }], onSave: () => { saved += 1; } });
  hub.subscribe(() => { told += 1; });
  const before = hub.getState();
  assert.equal(before.length, 1);
  hub.add('other', 'Two', 'https://example.org/');
  hub.add('swap', 'a/b', 'https://example.org/');
  hub.add('swap', 'Two', 'http://example.org/');
  hub.add('swap', 'Two', 'example.com');
  hub.add('swap', 'ONE', 'https://example.org/');
  assert.equal(hub.remove('loans', 'https://example.com/'), false);
  assert.equal(hub.remove('swap', 'https://example.org/'), false);
  assert.equal(hub.remove('other', 'https://example.com/'), false);
  assert.equal(hub.getState(), before);
  assert.deepEqual([saved, told], [0, 0]);
});

test('hub: each change is saved once and told once, a stopped listener hears no more, a failing save breaks nothing', () => {
  let saved = 0;
  let told = 0;
  const hub = createHub({ groups: GROUPS, onSave: () => { saved += 1; } });
  const stop = hub.subscribe(() => { told += 1; });
  const empty = hub.getState();
  hub.add('swap', 'One', 'https://example.com/');
  const one = hub.getState();
  hub.add('loans', 'Two', 'https://example.org/');
  assert.equal(hub.remove('swap', 'https://example.com/'), true);
  assert.deepEqual([saved, told], [3, 3]);
  assert.notEqual(one, empty);
  assert.notEqual(hub.getState(), one);
  stop();
  stop();
  hub.add('swap', 'Three', 'https://example.net/');
  assert.deepEqual([saved, told], [4, 3]);

  const fragile = createHub({ groups: GROUPS, onSave: () => { throw new Error('storage is full'); } });
  assert.equal(fragile.add('swap', 'One', 'https://example.com/').ok, true);
  assert.equal(fragile.remove('swap', 'https://example.com/'), true);
  assert.deepEqual(fragile.getState(), []);
});

test('hub: links stay in the order they were added, across groups and after one is removed', () => {
  const hub = createHub({ groups: GROUPS });
  hub.add('swap', 'Zed', 'https://example.com/z');
  hub.add('loans', 'Mid', 'https://example.com/m');
  hub.add('swap', 'Abe', 'https://example.com/a');
  hub.add('loans', 'Bea', 'https://example.com/b');
  assert.deepEqual(hub.getState().map((link) => link.name), ['Zed', 'Mid', 'Abe', 'Bea']);
  hub.remove('loans', 'https://example.com/m');
  hub.add('swap', 'Mid', 'https://example.com/m');
  assert.deepEqual(hub.getState().map((link) => `${link.group} ${link.name}`), ['swap Zed', 'swap Abe', 'loans Bea', 'swap Mid']);
});

test('hub: the longest list is counted over all groups, what is taken is named first, and one removed makes room', () => {
  const hub = createHub({ groups: GROUPS });
  for (let at = 0; at < HUB_LINKS_MAX; at += 1) assert.equal(hub.add(at % 2 === 0 ? 'swap' : 'loans', `Site ${at}`, `https://example.com/${at}`).ok, true);
  const full = hub.add('swap', 'One more', 'https://example.org/');
  assert.equal(full.ok === false && full.problem, 'full');
  assert.match(full.ok === false ? full.message : '', new RegExp(String(HUB_LINKS_MAX)));
  const taken = hub.add('swap', 'One more', 'https://example.com/0');
  assert.equal(taken.ok === false && taken.problem, 'link-taken');
  assert.equal(hub.getState().length, HUB_LINKS_MAX);
  assert.equal(hub.remove('loans', 'https://example.com/1'), true);
  assert.equal(hub.add('swap', 'One more', 'https://example.org/').ok, true);
  assert.equal(hub.getState().length, HUB_LINKS_MAX);
  assert.equal(HUB_LINKS_MAX, 40);
});

test('hub: what was saved by one list is the start of the next, with nothing lost', () => {
  let stored = '';
  const first = createHub({ groups: GROUPS, onSave: (list) => { stored = JSON.stringify(list); } });
  first.add('swap', 'One', 'App.Example.com/pools?x=1#top');
  first.add('loans', 'One', 'example.com:8443');
  first.add('swap', 'Two', 'example.org');
  first.remove('swap', 'https://example.org/');
  const second = createHub({ groups: GROUPS, saved: JSON.parse(stored) });
  assert.deepEqual(second.getState(), first.getState());
  assert.doesNotMatch(stored, /"host"/);
  // What a save was given is the saver's own copy.
  const careless = createHub({ groups: GROUPS, onSave: (list) => { list.length = 0; } });
  careless.add('swap', 'One', 'https://example.com/');
  assert.equal(careless.getState().length, 1);
});

test('hub: reading back tidies what it keeps, works the site name out again, and counts only what passes', () => {
  const read = readOwnHubLinks([
    { group: 'swap', name: '  Good ', url: ' HTTPS://Example.com ', host: 'known-site.com', extra: 1 },
    { group: 'swap', name: 'GOOD', url: 'https://example.org/' },
    { group: 7, name: 'Number', url: 'https://example.net/' },
    { group: 'swap', name: 7, url: 'https://example.net/' },
    { group: 'swap', name: 'No link' },
    ['swap', 'List', 'https://example.net/'],
  ], GROUPS);
  assert.deepEqual(read, [{ group: 'swap', name: 'Good', url: 'https://example.com/', host: 'example.com' }]);
  assert.deepEqual(readOwnHubLinks([{ group: 'swap', name: 'Good', url: 'https://example.com/' }], []), []);
  for (const nothing of [undefined, null, 7, {}, { length: 1, 0: { group: 'swap', name: 'Good', url: 'https://example.com/' } }]) assert.deepEqual(readOwnHubLinks(nothing, GROUPS), []);

  const bad = Array.from({ length: 60 }, (_, at) => ({ group: 'gone', name: `Bad ${at}`, url: `https://example.com/${at}` }));
  const good = Array.from({ length: HUB_LINKS_MAX + 5 }, (_, at) => ({ group: at % 2 === 0 ? 'swap' : 'loans', name: `Site ${at}`, url: `https://example.com/${at}` }));
  const many = readOwnHubLinks([...bad, ...good], GROUPS);
  assert.equal(many.length, HUB_LINKS_MAX);
  assert.deepEqual(many.map((link) => link.name), good.slice(0, HUB_LINKS_MAX).map((link) => link.name));
  // A list read back full is full.
  const full = createHub({ groups: GROUPS, saved: good }).add('swap', 'One more', 'https://example.org/');
  assert.equal(full.ok === false && full.problem, 'full');
});

test('hub link: the limit counts the link as it is kept, with https:// in front', () => {
  // 12 characters of site and slash, then a path. Typed without the scheme, eight more are added.
  const typed = (path: number) => 'example.com/' + 'a'.repeat(path);
  const longest = checkHubLink(typed(HUB_LINK_MAX - 20));
  assert.ok(longest.ok);
  if (longest.ok) assert.equal(longest.url.length, HUB_LINK_MAX);
  const over = checkHubLink(typed(HUB_LINK_MAX - 19));
  assert.ok(!over.ok && over.problem === 'too-long');
  // Typed with the scheme, nothing is added, so the same limit holds for what was typed.
  const whole = (path: number) => 'https://example.com/' + 'a'.repeat(path);
  assert.ok(checkHubLink(whole(HUB_LINK_MAX - 20)).ok);
  const wholeOver = checkHubLink(whole(HUB_LINK_MAX - 19));
  assert.ok(!wholeOver.ok && wholeOver.problem === 'too-long');
  // Capital letters in the scheme and the site's name do not change the length.
  const capitals = checkHubLink('HTTPS://EXAMPLE.COM/' + 'a'.repeat(HUB_LINK_MAX - 20));
  assert.ok(capitals.ok);
});

test('hub link: every link that can be added is read back after saving', () => {
  for (const path of [0, 1, 100, HUB_LINK_MAX - 21, HUB_LINK_MAX - 20, HUB_LINK_MAX - 19, HUB_LINK_MAX - 12, HUB_LINK_MAX]) {
    let saved: unknown = null;
    const hub = createHub({ groups: ['swap'], saved: null, onSave: (links) => { saved = links; } });
    const added = hub.add('swap', 'Long', 'example.com/' + 'a'.repeat(path));
    if (!added.ok) {
      assert.equal(saved, null, `nothing is saved for a refused link (path ${path})`);
      continue;
    }
    const back = readOwnHubLinks(JSON.parse(JSON.stringify(saved)), ['swap']);
    assert.deepEqual(back.map((link) => link.url), [added.link.url], `path ${path}`);
  }
});
