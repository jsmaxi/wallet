// Tests for the demo site's build step. Node's built-in modules only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { configText, walletFromSetting } from '../dapp/make-config.mjs';

test('setting: no value means that no wallet is named', () => {
  for (const nothing of [undefined, null, '', '   ', '\n', 7, {}, []]) assert.equal(walletFromSetting(nothing), null);
});

test('setting: an https address is kept as scheme, host and port alone', () => {
  assert.equal(walletFromSetting('https://wallet.example'), 'https://wallet.example');
  assert.equal(walletFromSetting('  https://wallet.example/  '), 'https://wallet.example');
  assert.equal(walletFromSetting('https://wallet.example/some/path?x=1#ask'), 'https://wallet.example');
  assert.equal(walletFromSetting('https://wallet.example:8443/app'), 'https://wallet.example:8443');
  assert.equal(walletFromSetting('https://wallet.example:443'), 'https://wallet.example', 'the usual port is left out');
  assert.equal(walletFromSetting('HTTPS://Wallet.Example'), 'https://wallet.example');
  assert.equal(walletFromSetting('https://sub.wallet.example'), 'https://sub.wallet.example');
});

test('setting: plain http is taken only for a wallet on this computer', () => {
  assert.equal(walletFromSetting('http://localhost:8081'), 'http://localhost:8081');
  assert.equal(walletFromSetting('http://127.0.0.1:8081/'), 'http://127.0.0.1:8081');
  assert.equal(walletFromSetting('http://[::1]:8081'), 'http://[::1]:8081');
  assert.equal(walletFromSetting('http://localhost'), 'http://localhost');
  for (const refused of ['http://wallet.example', 'http://localhost.example', 'http://example.localhost.evil.example', 'http://127.0.0.1.example', 'http://192.168.1.5:8081']) {
    assert.throws(() => walletFromSetting(refused), /must start with https/, refused);
  }
});

test('setting: other kinds of address are refused', () => {
  for (const refused of ['ftp://wallet.example', 'javascript:alert(1)', 'data:text/html,x', 'file:///wallet.html', 'ws://localhost:8081', 'wss://wallet.example', 'about:blank', 'blob:https://wallet.example/1']) {
    assert.throws(() => walletFromSetting(refused), /must start with https/, refused);
  }
});

test('setting: text that is not an address is refused with a hint', () => {
  for (const refused of ['wallet.example', 'wallet', '//wallet.example', 'https://', 'https:// wallet.example', 'not an address']) {
    assert.throws(() => walletFromSetting(refused), /WALLET_URL/, refused);
  }
});

test('setting: an address that carries a user name or a password is refused', () => {
  for (const refused of ['https://user@wallet.example', 'https://user:secret@wallet.example', 'https://:secret@wallet.example', 'http://user@localhost:8081']) {
    assert.throws(() => walletFromSetting(refused), /user name or a password/, refused);
  }
  // A host that only looks like the wallet in front of an @ is such an address too.
  assert.throws(() => walletFromSetting('https://wallet.example@elsewhere.example'), /user name or a password/);
});

test('config: the file sets one value on the page and nothing else', () => {
  for (const [setting, wallet] of [[undefined, null], ['', null], ['https://wallet.example/path', 'https://wallet.example'], ['http://localhost:8081', 'http://localhost:8081']]) {
    const page = {};
    page.globalThis = page;
    vm.runInNewContext(configText(setting), page);
    assert.deepEqual(Object.keys(page).sort(), ['demoSiteConfig', 'globalThis']);
    assert.deepEqual({ ...page.demoSiteConfig }, { wallet });
  }
});

test('config: the text is a comment, one statement and a line end', () => {
  const text = configText('https://wallet.example');
  const lines = text.split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^\/\/ /);
  assert.equal(lines[1], 'globalThis.demoSiteConfig = {"wallet":"https://wallet.example"};');
  assert.equal(lines[2], '');
  assert.equal(configText(undefined).split('\n')[1], 'globalThis.demoSiteConfig = {"wallet":null};');
});

test('config: a value that is refused writes nothing, it throws', () => {
  assert.throws(() => configText('http://wallet.example'), /must start with https/);
  assert.throws(() => configText('javascript:alert(1)'), /must start with https/);
  assert.throws(() => configText('nonsense'), /WALLET_URL/);
});

test('config: nothing of a value can leave the quoted text', () => {
  // An address is reduced to scheme, host and port before it is written, so quotes, tags and
  // line ends in a path never reach the file.
  for (const setting of ['https://wallet.example/";alert(1);//', 'https://wallet.example/</script><script>alert(1)</script>', 'https://wallet.example/\u2028x', "https://wallet.example/'+alert(1)+'"]) {
    assert.equal(configText(setting).split('\n')[1], 'globalThis.demoSiteConfig = {"wallet":"https://wallet.example"};', setting);
  }
});

test('config: reading the module as a library writes no file', async () => {
  // The file is written only when the module is run as a program. These tests import it.
  const file = fileURLToPath(new URL('../dapp/config.js', import.meta.url));
  const before = await access(file).then(() => true, () => false);
  await import('../dapp/make-config.mjs');
  const after = await access(file).then(() => true, () => false);
  assert.equal(after, before);
});
