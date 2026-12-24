// Network settings: the addresses the wallet reads the network through, and the name of the network
// it signs for. Empty fields mean what is built in, which is the Stellar test network.
//
// A person may put their own service here. The wallet cannot know who runs it, and says so before
// anything else. What it can do, it does: before settings are kept, each changed address is asked
// which network it serves, and one that does not answer or serves another network is not taken.
// Kept settings come into use when the page is loaded again, everywhere at once.
import { useEffect, useRef, useState } from 'react';
import { TESTNET, checkNetworkSettings, customParts } from '@jayx/core';
import type { NetworkField, NetworkSettings } from '@jayx/core';
import { useBackLock } from '../back';
import { NETWORK, NETWORK_OWN, NETWORK_SETTINGS, confirmNetwork, keepNetworkSettings, keptNetworkSettings, siteOf } from '../network';
import { Body, Button, Card, Field, Heading, Hint, Notice, Problem, Progress, Row, Screen, TextButton, Title } from '../ui';

const same = (a: NetworkSettings, b: NetworkSettings): boolean =>
  a.rpcUrl === b.rpcUrl && a.horizonUrl === b.horizonUrl && a.passphrase === b.passphrase;

const WHERE: Record<'rpc' | 'horizon', NetworkField> = { rpc: 'rpcUrl', horizon: 'horizonUrl' };

export function Network({ onClose }: { onClose: () => void }) {
  // What is kept in the browser. It differs from what is in use between a change and the next load of the page.
  const [kept, setKept] = useState<NetworkSettings>(keptNetworkSettings);
  const [rpcUrl, setRpcUrl] = useState(kept.rpcUrl ?? '');
  const [horizonUrl, setHorizonUrl] = useState(kept.horizonUrl ?? '');
  const [passphrase, setPassphrase] = useState(kept.passphrase ?? '');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<{ field: NetworkField | null; message: string } | null>(null);
  const [said, setSaid] = useState('');
  const here = useRef(true);
  useEffect(() => () => { here.current = false; }, []);
  useBackLock(checking);

  const waits = !same(kept, NETWORK_SETTINGS);
  const keptOwn = customParts(TESTNET, kept);
  const typed = rpcUrl.trim() !== '' || horizonUrl.trim() !== '' || passphrase.trim() !== '';

  function change(set: (text: string) => void) {
    return (text: string) => { set(text); setProblem(null); setSaid(''); };
  }

  async function save() {
    setSaid('');
    const read = checkNetworkSettings({ rpcUrl, horizonUrl, passphrase }, TESTNET);
    if (!read.ok) { setProblem({ field: read.field, message: read.message }); return; }
    // An address on this computer is read by the engine, but the parts that open a wallet do not take plain http.
    const plain = (['rpcUrl', 'horizonUrl'] as const).find((field) => (read.settings[field] ?? '').startsWith('http://'));
    if (plain) { setProblem({ field: plain, message: 'This build does not use addresses over plain http yet, also not on this computer. Use an address that starts with https://' }); return; }
    setProblem(null);
    setChecking(true);
    const answer = await confirmNetwork(read.settings);
    if (!here.current) return;
    setChecking(false);
    if (!answer.ok) { setProblem({ field: WHERE[answer.where], message: `${answer.message} Nothing was changed.` }); return; }
    if (!keepNetworkSettings(read.settings)) { setProblem({ field: null, message: 'This browser refused to keep the settings. Nothing was changed.' }); return; }
    setKept(read.settings);
    setRpcUrl(read.settings.rpcUrl ?? ''); setHorizonUrl(read.settings.horizonUrl ?? ''); setPassphrase(read.settings.passphrase ?? '');
    setSaid(Object.keys(read.settings).length === 0 ? 'Nothing of your own is set. The wallet uses what is built in.' : 'Checked and kept.');
  }

  function reset() {
    if (!keepNetworkSettings({})) { setProblem({ field: null, message: 'This browser refused to change the settings.' }); return; }
    setKept({});
    setRpcUrl(''); setHorizonUrl(''); setPassphrase('');
    setProblem(null);
    setSaid('Your own settings were removed.');
  }

  const problemAt = (field: NetworkField) => (problem && problem.field === field ? <Problem>{problem.message}</Problem> : null);

  return (
    <Screen foot={<Button label="Back" kind="quiet" disabled={checking} onPress={onClose} />}>
      <Title>Network</Title>
      <Body>Where the wallet reads the network from, and the network it signs for. Testnet is the only network in this build.</Body>
      <Notice tone="caution" icon="warning">
        Addresses you set here are your own responsibility. Whoever runs them sees this wallet&apos;s address and what it does, and can show wrong balances, wrong activity and wrong previews. The wallet cannot check who runs a service or whether it is safe. Use one you trust, or leave the fields empty.
      </Notice>

      <Card>
        <Heading>In use now</Heading>
        <Row label="Network">{NETWORK_OWN.passphrase ? 'A network set by you' : 'Stellar test network (Testnet)'}</Row>
        <Row label="Signs as">{NETWORK.passphrase}</Row>
        <Row label="RPC">{siteOf(NETWORK.rpcUrl)}{NETWORK_OWN.rpcUrl ? ', set by you' : ', built in'}</Row>
        <Row label="Horizon">{siteOf(NETWORK.horizonUrl)}{NETWORK_OWN.horizonUrl ? ', set by you' : ', built in'}</Row>
        <Hint>Only the site&apos;s name of an address is shown, since an address may carry an access key.</Hint>
      </Card>

      <Card>
        <Heading>Your own settings</Heading>
        <Hint>Leave a field empty to use what is built in, which shows in grey. Kept on this browser only.</Hint>
        <Field label="RPC address" value={rpcUrl} onChangeText={change(setRpcUrl)} placeholder={TESTNET.rpcUrl} exact disabled={checking} />
        <Hint>Balances, previews and activity are read here, and wallets are opened through it.</Hint>
        {problemAt('rpcUrl')}
        <Field label="Horizon address" value={horizonUrl} onChangeText={change(setHorizonUrl)} placeholder={TESTNET.horizonUrl} exact disabled={checking} />
        <Hint>Used to find the transaction that created a wallet.</Hint>
        {problemAt('horizonUrl')}
        <Field label="Network passphrase" value={passphrase} onChangeText={change(setPassphrase)} placeholder={TESTNET.passphrase} exact disabled={checking} />
        <Hint>The name of the network every signature is made for. Both addresses must serve this network.</Hint>
        {problemAt('passphrase')}
        {passphrase.trim() !== '' && passphrase.trim() !== TESTNET.passphrase ? (
          <Notice tone="caution" icon="warning">
            This wallet&apos;s contracts, tokens and fee sponsor are on the Stellar test network. On another network most of the wallet will not work, and wallets made on testnet do not exist there.
          </Notice>
        ) : null}
        {problem && problem.field === null ? <Problem>{problem.message}</Problem> : null}
        {/* The button shows that it is busy. The line under it says what is being waited for. */}
        {checking ? <Progress spinner={false}>Asking each address which network it serves. This takes a few seconds.</Progress> : null}
        {/* The one filled button: this one, or the reload below once there is something to reload for. */}
        <Button label="Check and save" kind={waits ? 'secondary' : 'primary'} busy={checking} disabled={!typed && !keptOwn.any} onPress={() => void save()} />
        {said ? <Hint>{said}</Hint> : null}
        {keptOwn.any && !checking ? <TextButton label="Back to the built-in settings" icon="close" onPress={reset} /> : null}
      </Card>

      {waits ? (
        <Card>
          <Heading>Load the page again to use them</Heading>
          <Body>The settings are kept, but the wallet still uses the earlier ones. It takes the new ones when the page is loaded again.</Body>
          <Button label="Reload now" kind="primary" onPress={() => { (globalThis as any).location?.reload(); }} />
          <Hint>The fee sponsor keeps its own connection to the test network. It is not changed by these settings.</Hint>
        </Card>
      ) : null}
    </Screen>
  );
}
