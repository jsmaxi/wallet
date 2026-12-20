// Expo web spike: the same flow as spikes/smart-account, but bundled by Expo (Metro) and drawn with React Native components.
// Passkey -> smart account on the Stellar testnet -> one transfer whose fee is paid by a throwaway account.
// Test network only. Unaudited.
import { useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Asset, Keypair, rpc } from '@stellar/stellar-sdk';
import { SmartAccountKit } from 'smart-account-kit';

// Stellar testnet values published in the kit's demo configuration.
const RPC_URL = 'https://soroban-testnet.stellar.org';
const HORIZON_URL = 'https://horizon-testnet.stellar.org';
const FRIENDBOT_URL = 'https://friendbot.stellar.org';
const PASSPHRASE = 'Test SDF Network ; September 2015';
const ACCOUNT_WASM_HASH = 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1';
const WEBAUTHN_VERIFIER = 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F';
const NATIVE_TOKEN = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const SEND_AMOUNT = 1;
const EXPLORER = 'https://stellar.expert/explorer/testnet';

type Section = 'env' | 'payer' | 'create' | 'fund' | 'send';
type Status = 'ok' | 'fail' | 'info' | 'warn';
type Row = { section: Section; status: Status; label: string; detail?: string; link?: string };
type Done = Record<Section, boolean | null>;

const WORD: Record<Status, string> = { ok: 'OK', fail: 'FAIL', info: 'INFO', warn: 'NOTE' };
const TITLES: Record<Section, string> = {
  env: 'Start: this build', payer: 'Step 1: fee payer', create: 'Step 2: create wallet', fund: 'Step 3: test funds', send: 'Step 4: send',
};
const ORDER: Section[] = ['env', 'payer', 'create', 'fund', 'send'];

const seconds = (t0: number) => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
function say(err: any): string {
  const name = err && err.name && err.name !== 'Error' ? `${err.name}: ` : '';
  const code = err && err.code ? `[${err.code}] ` : '';
  const text = `${name}${code}${(err && err.message) || String(err)}`.slice(0, 600);
  const cancelled = (err && err.name === 'NotAllowedError') || /timed out or was not allowed/i.test(text);
  if (/request is not allowed/i.test(text)) return `The browser refused to open the passkey prompt, most likely because this tab was not in front at that moment. Nothing was sent. Press the button again and keep this window in front until the device prompt appears. (${text})`;
  return cancelled ? `The device prompt was cancelled or timed out. Nothing was sent; press the button to try again. (${text})` : text;
}

function environmentRows(): Row[] {
  const rows: Row[] = [];
  const g: any = globalThis;
  const onWeb = Platform.OS === 'web';
  rows.push({ section: 'env', status: onWeb ? 'ok' : 'fail', label: `Running as: ${Platform.OS}`, detail: onWeb ? 'React Native components drawn in a browser by Expo.' : 'This test is for the web target only.' });
  if (onWeb) {
    // Which addresses did this page load code from? In a real Expo build: only its own.
    const outside = new Set<string>();
    try {
      for (const entry of g.performance.getEntriesByType('resource')) {
        const url = new URL(entry.name);
        if (url.origin !== g.location.origin && (entry.initiatorType === 'script' || /\.m?js$/.test(url.pathname))) outside.add(url.host);
      }
    } catch { /* not measurable in this browser */ }
    rows.push(outside.size
      ? { section: 'env', status: 'warn', label: 'Code was loaded from other addresses', detail: [...outside].join(', ') }
      : { section: 'env', status: 'ok', label: 'All code came from this address', detail: 'The Stellar kit and SDK are inside the app bundle. Nothing is loaded from a CDN.' });
    const origin = g.location ? g.location.origin : '';
    const secure = !!g.isSecureContext;
    const passkeys = typeof g.PublicKeyCredential !== 'undefined';
    rows.push({ section: 'env', status: secure ? 'ok' : 'fail', label: `Address: ${origin}`, detail: secure ? `Passkeys made here are tied to the name "${g.location.hostname}".` : 'Passkeys need an HTTPS or localhost address.' });
    rows.push({ section: 'env', status: passkeys ? 'ok' : 'fail', label: passkeys ? 'Passkey support present' : 'This browser has no passkey support' });
  }
  return rows;
}

export default function App() {
  const [rows, setRows] = useState<Row[]>(environmentRows);
  const [done, setDone] = useState<Done>({ env: true, payer: null, create: null, fund: null, send: null });
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const payer = useRef<any>(null);              // throwaway testnet keypair; lives in memory only
  const kit = useRef<any>(null);
  const wallet = useRef<string | null>(null);
  const balances = useRef<{ wallet: number; payer: number } | null>(null);   // last known, so step 4 opens the device prompt sooner

  const add = (section: Section, status: Status, label: string, detail = '', link = '') =>
    setRows((prev) => [...prev, { section, status, label, detail, link }]);
  const clear = (...sections: Section[]) => setRows((prev) => prev.filter((r) => !sections.includes(r.section)));
  const mark = (patch: Partial<Done>) => setDone((prev) => ({ ...prev, ...patch }));

  async function payerBalance(): Promise<number> {
    const res = await fetch(`${HORIZON_URL}/accounts/${payer.current.publicKey()}`);
    if (!res.ok) throw new Error(`fee payer account not found (${res.status})`);
    const body = await res.json();
    return Number(body.balances.find((b: any) => b.asset_type === 'native').balance);
  }
  async function walletBalance(): Promise<number> {
    const res: any = await new rpc.Server(RPC_URL).getSACBalance(wallet.current as string, Asset.native(), PASSPHRASE);
    return res && res.balanceEntry ? Number(res.balanceEntry.amount) / 1e7 : 0;
  }

  async function rememberBalances() {
    try { balances.current = { wallet: await walletBalance(), payer: await payerBalance() }; } catch { balances.current = null; }
  }

  async function run(label: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(label); setNote('');
    try { await work(); } catch (err) { console.error(err); } finally { setBusy(null); }
  }

  const preparePayer = () => run('Asking the faucet…', async () => {
    clear('payer', 'create', 'fund', 'send'); mark({ payer: null, create: null, fund: null, send: null });
    try {
      const net = await new rpc.Server(RPC_URL).getNetwork();
      if (net.passphrase !== PASSPHRASE) throw new Error(`unexpected network: ${net.passphrase}`);
      const pair = Keypair.random();
      const t0 = Date.now();
      const res = await fetch(`${FRIENDBOT_URL}/?addr=${pair.publicKey()}`);
      if (!res.ok) throw new Error(`the faucet answered ${res.status}`);
      payer.current = pair; wallet.current = null; balances.current = null;
      kit.current = new SmartAccountKit({
        rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE,
        accountWasmHash: ACCOUNT_WASM_HASH, webauthnVerifierAddress: WEBAUTHN_VERIFIER,
        deployerSecret: pair.secret(),            // this throwaway account pays the fees
        rpName: 'Expo web spike',
        indexerUrl: false,                        // no third-party lookup service
      } as any);
      add('payer', 'ok', `Fee payer created and filled in ${seconds(t0)}`, pair.publicKey(), `${EXPLORER}/account/${pair.publicKey()}`);
      add('payer', 'info', `Fee payer balance: ${(await payerBalance()).toFixed(2)} test XLM`);
      mark({ payer: true });
    } catch (err) { add('payer', 'fail', 'Fee payer was not prepared', say(err)); mark({ payer: false }); }
  });

  const createWallet = () => run('Waiting for your device, then the network…', async () => {
    clear('create', 'fund', 'send'); mark({ create: null, fund: null, send: null });
    const t0 = Date.now();
    let out: any;
    try { out = await kit.current.createWallet('Expo web spike', `spike-${Date.now().toString(36)}`, { autoSubmit: true }); }
    catch (err) { add('create', 'fail', 'Wallet was not created', say(err)); mark({ create: false }); return; }
    const sub = out.submitResult;
    if (sub && sub.success === false) { add('create', 'fail', 'Passkey made, but the account was not created on the network', say(sub.error)); mark({ create: false }); return; }
    wallet.current = out.contractId;
    add('create', 'ok', `Wallet created in ${seconds(t0)}`, out.contractId, `${EXPLORER}/contract/${out.contractId}`);
    if (sub && sub.hash) add('create', 'info', 'Creation transaction', sub.hash, `${EXPLORER}/tx/${sub.hash}`);
    try { add('create', 'info', `Wallet balance: ${(await walletBalance()).toFixed(2)} test XLM`, 'Empty, and it still exists: creating it cost the wallet nothing.'); }
    catch (err) { add('create', 'warn', 'Balance could not be read', say(err)); }
    await rememberBalances();
    mark({ create: true });
  });

  const fundWallet = () => run('Asking the faucet…', async () => {
    clear('fund'); mark({ fund: null });
    const t0 = Date.now();
    try {
      const res: any = await kit.current.fundWallet(NATIVE_TOKEN);
      if (!res || res.success === false) { add('fund', 'fail', 'No test funds arrived', say(res && res.error)); mark({ fund: false }); return; }
      add('fund', 'ok', `Test funds arrived in ${seconds(t0)}`, res.hash || '', res.hash ? `${EXPLORER}/tx/${res.hash}` : '');
      add('fund', 'info', `Wallet balance: ${(await walletBalance()).toFixed(2)} test XLM`);
      await rememberBalances();
      mark({ fund: true });
    } catch (err) { add('fund', 'fail', 'No test funds arrived', say(err)); mark({ fund: false }); }
  });

  const sendPayment = () => run('Preparing… keep this window in front', async () => {
    clear('send'); mark({ send: null });
    if (!balances.current) await rememberBalances();     // normally known already: the less waiting before the device prompt, the better
    const before = balances.current ? balances.current.wallet : null;
    const payerBefore = balances.current ? balances.current.payer : null;
    const t0 = Date.now();
    let res: any;
    try { res = await kit.current.transfer(NATIVE_TOKEN, payer.current.publicKey(), SEND_AMOUNT); }
    catch (err) { add('send', 'fail', 'Payment was not sent', say(err)); mark({ send: false }); return; }
    if (!res || res.success === false) { add('send', 'fail', 'Payment was not sent', say(res && res.error)); mark({ send: false }); return; }
    add('send', 'ok', `Sent ${SEND_AMOUNT} test XLM in ${seconds(t0)}`, res.hash, `${EXPLORER}/tx/${res.hash}`);
    try {
      if (before === null || payerBefore === null) throw new Error('the balances before the payment were not read');
      const after = await walletBalance(); const payerAfter = await payerBalance();
      balances.current = { wallet: after, payer: payerAfter };
      add('send', 'info', `Wallet balance: ${before.toFixed(7)} → ${after.toFixed(7)} test XLM`);
      const extra = before - after - SEND_AMOUNT;
      if (Math.abs(extra) < 1e-7) add('send', 'ok', 'The wallet paid no fee', `It went down by exactly ${SEND_AMOUNT}.`);
      else add('send', 'warn', 'The wallet balance changed by an unexpected amount', `Difference beyond the payment: ${extra.toFixed(7)}`);
      add('send', 'info', `The fee payer paid the network fee: ${(payerBefore + SEND_AMOUNT - payerAfter).toFixed(7)} test XLM`);
    } catch (err) { add('send', 'warn', 'Balances could not be compared', say(err)); }
    mark({ send: true });
  });

  let verdict = 'Run steps 1 to 4 to get a verdict.';
  if (rows.some((r) => r.section === 'env' && r.status === 'fail')) verdict = 'Not ready: see "Start: this build".';
  else if (done.payer === false) verdict = 'Stopped at step 1: the fee payer could not be prepared.';
  else if (done.create === false) verdict = 'Stopped at step 2: the wallet was not created.';
  else if (done.fund === false) verdict = 'Stopped at step 3: the wallet got no test funds.';
  else if (done.send === false) verdict = 'Stopped at step 4: the payment did not go through.';
  else if (done.send) verdict = 'Works under Expo web: passkey wallet created on testnet and a payment sent, with fees paid by another account.';
  else if (done.fund) verdict = 'Wallet created and funded. Now run step 4.';
  else if (done.create) verdict = 'Wallet created. Now run step 3.';
  else if (done.payer) verdict = 'Fee payer ready. Now run step 2.';

  const report = [
    'Expo web spike report',
    `Page: ${Platform.OS === 'web' && (globalThis as any).location ? (globalThis as any).location.origin : Platform.OS}`,
    `When: ${new Date().toISOString()}`,
    `Verdict: ${verdict}`,
    ...ORDER.flatMap((s) => {
      const own = rows.filter((r) => r.section === s);
      if (!own.length) return [];
      return ['', TITLES[s], ...own.map((r) => `  [${WORD[r.status]}] ${r.label}${r.detail ? ` — ${r.detail}` : ''}${r.link ? ` ${r.link}` : ''}`)];
    }),
  ].join('\n');

  async function copyReport() {
    try { await (globalThis as any).navigator.clipboard.writeText(report); setNote('Copied.'); }
    catch { setNote('Could not copy. Select the report text and copy it by hand.'); }
  }

  const steps: { section: Section; title: string; hint: string; button: string; action: () => void; enabled: boolean }[] = [
    { section: 'payer', title: 'Step 1 · Prepare the fee payer', hint: 'Makes a throwaway testnet account and fills it from the testnet faucet. It pays every network fee. No prompt.', button: 'Prepare fee payer', action: preparePayer, enabled: true },
    { section: 'create', title: 'Step 2 · Create the wallet', hint: 'Your device asks for a PIN, fingerprint or face to make a passkey. The wallet account is then created on the testnet.', button: 'Create wallet', action: createWallet, enabled: !!done.payer },
    { section: 'fund', title: 'Step 3 · Get test funds', hint: 'Puts test XLM into the wallet from the testnet faucet. No prompt.', button: 'Get test XLM', action: fundWallet, enabled: !!done.create },
    { section: 'send', title: 'Step 4 · Send a payment', hint: `Sends ${SEND_AMOUNT} test XLM from the wallet to the fee payer. Your device asks you to approve it a few seconds after you press the button: keep this window in front until then.`, button: `Send ${SEND_AMOUNT} XLM`, action: sendPayment, enabled: !!done.create },
  ];

  const renderRows = (section: Section) => rows.filter((r) => r.section === section).map((r, i) => (
    <View key={`${section}-${i}`} style={styles.row}>
      <Text style={[styles.badge, styles[r.status]]}>{WORD[r.status]}</Text>
      <View style={styles.rowBody}>
        <Text style={styles.label}>{r.label}</Text>
        {r.detail ? <Text style={styles.detail} selectable>{r.detail}</Text> : null}
        {r.link ? <Text style={styles.link} accessibilityRole="link" onPress={() => Linking.openURL(r.link as string)}>View on the explorer</Text> : null}
      </View>
    </View>
  ));

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text style={styles.kicker}>EXPO WEB SPIKE · TESTNET</Text>
      <Text style={styles.h1} accessibilityRole="header">Smart account under Expo</Text>
      <Text style={styles.lead}>Creates a passkey wallet on the Stellar testnet and sends one payment from it, with the fees paid by a separate throwaway account. Test network only: nothing here has real value. Unaudited.</Text>

      <View style={styles.card}>
        <Text style={styles.h2}>Start · This build</Text>
        {renderRows('env')}
      </View>

      {steps.map((s) => {
        const off = !!busy || !s.enabled;
        return (
          <View key={s.section} style={styles.card}>
            <Text style={styles.h2}>{s.title}</Text>
            <Text style={styles.hint}>{s.hint}</Text>
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: off }} disabled={off} onPress={s.action} style={[styles.button, off && styles.buttonOff]}>
              <Text style={styles.buttonText}>{s.button}</Text>
            </Pressable>
            {renderRows(s.section)}
          </View>
        );
      })}

      <View style={styles.card}>
        <Text style={styles.h2}>Result · Verdict</Text>
        <Text style={styles.verdict}>{busy || verdict}</Text>
        <Text style={styles.hint}>Report (public addresses and transaction identifiers only; the fee payer's secret key is never shown)</Text>
        <Text style={styles.report} selectable>{report}</Text>
        <Pressable accessibilityRole="button" onPress={copyReport} style={[styles.button, styles.quiet]}>
          <Text style={styles.buttonText}>Copy report</Text>
        </Pressable>
        {note ? <Text style={styles.hint}>{note}</Text> : null}
      </View>

      <Text style={styles.foot}>Nothing is stored: reloading the page starts over. The passkey itself stays in your device until you delete it there.</Text>
      <Text style={styles.foot}>Unaudited test page. Not affiliated with the Stellar Development Foundation.</Text>
    </ScrollView>
  );
}

const INK = '#0B1426';
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: INK },
  content: { padding: 20, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
  kicker: { color: '#9AA7BD', fontSize: 12, fontWeight: '600', letterSpacing: 1.2 },
  h1: { color: '#F3F5F9', fontSize: 28, fontWeight: '700', marginTop: 8 },
  lead: { color: '#B9C3D6', fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: 8 },
  card: { backgroundColor: '#111D36', borderColor: '#22314F', borderWidth: 1, borderRadius: 14, padding: 16, marginTop: 16 },
  h2: { color: '#F3F5F9', fontSize: 17, fontWeight: '700' },
  hint: { color: '#9AA7BD', fontSize: 13, lineHeight: 19, marginTop: 6 },
  button: { backgroundColor: '#1F64E5', borderRadius: 10, paddingVertical: 12, paddingHorizontal: 16, marginTop: 12, alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  buttonOff: { opacity: 0.4 },
  quiet: { backgroundColor: '#22314F' },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', marginTop: 12 },
  rowBody: { flex: 1, marginLeft: 10 },
  badge: { width: 48, textAlign: 'center', fontSize: 11, fontWeight: '700', paddingVertical: 3, borderRadius: 6, overflow: 'hidden', alignSelf: 'flex-start' },
  ok: { backgroundColor: '#123D2A', color: '#5FE0A2' },
  fail: { backgroundColor: '#4A1620', color: '#FF8A98' },
  info: { backgroundColor: '#172B52', color: '#8FB6FF' },
  warn: { backgroundColor: '#4A3A12', color: '#FFD479' },
  label: { color: '#F3F5F9', fontSize: 14, fontWeight: '600' },
  detail: { color: '#B9C3D6', fontSize: 13, lineHeight: 18, marginTop: 2 },
  link: { color: '#4C8DFF', fontSize: 13, marginTop: 2, textDecorationLine: 'underline' },
  verdict: { color: '#F3F5F9', fontSize: 15, fontWeight: '600', marginTop: 8 },
  report: { color: '#B9C3D6', fontSize: 12, lineHeight: 17, marginTop: 8, padding: 12, backgroundColor: '#0B1426', borderRadius: 8, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined },
  foot: { color: '#7E8BA3', fontSize: 12, lineHeight: 17, marginTop: 14 },
});
