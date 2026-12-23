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
