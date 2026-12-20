// Build check: shows that the app, the wallet engine (packages/core) and the Stellar libraries
// are bundled together, and lets you try the engine's address and amount rules.
// Test network only. Unaudited.
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Networks } from '@stellar/stellar-sdk';
import { SmartAccountKit } from 'smart-account-kit';
import {
  CORE_VERSION, TESTNET, STELLAR_DECIMALS,
  parseAddress, truncateMiddle, inGroups, parseAmount, formatUnits, explainError, nativeToken,
} from '@jayx/core';

type Status = 'ok' | 'fail' | 'warn';
type Row = { status: Status; label: string; detail: string };
const WORD: Record<Status, string> = { ok: 'OK', fail: 'FAIL', warn: 'NOTE' };

function check(label: string, run: () => string): Row {
  try { return { status: 'ok', label, detail: run() }; }
  catch (err) { return { status: 'fail', label, detail: explainError(err).detail }; }
}
function expect(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function buildRows(): Row[] {
  const g: any = globalThis;
  const rows: Row[] = [];

  rows.push(check('Wallet engine is in the bundle', () => `packages/core ${CORE_VERSION}, network: ${TESTNET.label}`));

  rows.push(check('Engine: addresses', () => {
    const verifier = parseAddress(TESTNET.webauthnVerifier);
    expect(verifier.ok && verifier.kind === 'contract', 'a known contract address was not accepted');
    expect(!parseAddress(TESTNET.webauthnVerifier.slice(0, 55) + 'A').ok, 'a damaged address was accepted');
    return `Accepts ${truncateMiddle(TESTNET.webauthnVerifier)}, rejects a damaged copy.`;
  }));

  rows.push(check('Engine: amounts without rounding errors', () => {
    const a = parseAmount('0.1', STELLAR_DECIMALS);
    const b = parseAmount('0.2', STELLAR_DECIMALS);
    expect(a.ok && b.ok, 'plain amounts were not accepted');
    const sum = a.ok && b.ok ? formatUnits(a.units + b.units, STELLAR_DECIMALS) : '';
    expect(sum === '0.3', `0.1 + 0.2 gave ${sum}`);
    return '0.1 + 0.2 = 0.3, exactly.';
  }));

  rows.push(check('Stellar SDK is in the bundle', () => {
    expect(Networks.TESTNET === TESTNET.passphrase, 'the SDK and the engine disagree about the test network');
    return 'The SDK and the engine agree on the test network.';
  }));

  rows.push(check('Smart-account kit is in the bundle', () => {
    expect(typeof SmartAccountKit === 'function', 'the kit did not load');
    return 'Loaded. Not used yet: no wallet is created on this screen.';
  }));

  if (Platform.OS === 'web') {
    const outside = new Set<string>();
    try {
      for (const entry of g.performance.getEntriesByType('resource')) {
        const url = new URL(entry.name);
        if (url.origin !== g.location.origin && (entry.initiatorType === 'script' || /\.m?js$/.test(url.pathname))) outside.add(url.host);
      }
    } catch { /* not measurable in this browser */ }
    rows.push(outside.size
      ? { status: 'warn', label: 'Code was loaded from other addresses', detail: [...outside].join(', ') }
      : { status: 'ok', label: 'All code came from this address', detail: 'Nothing is loaded from a CDN.' });
    rows.push({
      status: g.isSecureContext && typeof g.PublicKeyCredential !== 'undefined' ? 'ok' : 'fail',
      label: 'Passkeys can be used on this address',
      detail: g.location ? g.location.origin : '',
    });
  } else {
    rows.push({ status: 'warn', label: `Running as: ${Platform.OS}`, detail: 'This step targets the web build.' });
  }
  return rows;
}

export function BuildCheck({ onClose }: { onClose: () => void }) {
  const [rows] = useState<Row[]>(buildRows);
  const [address, setAddress] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const xlm = nativeToken(TESTNET);
  const parsedAddress = parseAddress(address);
  const parsedAmount = parseAmount(amount, xlm.decimals);
  const failed = rows.filter((r) => r.status === 'fail').length;
  const verdict = failed === 0
    ? 'Workspace works: the app, the engine and the Stellar libraries are built together.'
    : `Not ready: ${failed} check${failed === 1 ? '' : 's'} failed.`;

  const report = [
    'Build check report',
    `Page: ${Platform.OS === 'web' && (globalThis as any).location ? (globalThis as any).location.origin : Platform.OS}`,
    `When: ${new Date().toISOString()}`,
    `Verdict: ${verdict}`,
    '',
    ...rows.map((r) => `  [${WORD[r.status]}] ${r.label}${r.detail ? `: ${r.detail}` : ''}`),
  ].join('\n');

  async function copyReport() {
    try { await (globalThis as any).navigator.clipboard.writeText(report); setNote('Copied.'); }
    catch { setNote('Could not copy. Select the report text and copy it by hand.'); }
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.topLine}>
        <Text style={styles.kicker}>JAYX WALLET</Text>
        <Text style={styles.marker} accessibilityLabel="Test network">TESTNET</Text>
      </View>
      <Text style={styles.h1} accessibilityRole="header">Build check</Text>
      <Text style={styles.lead}>Checks that this build is put together correctly. Nothing is sent and no wallet is created here.</Text>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}>
        <Text style={styles.buttonText}>Back to the wallet</Text>
      </Pressable>

      <View style={styles.card}>
        <Text style={styles.h2}>This build</Text>
        {rows.map((r, i) => (
          <View key={i} style={styles.row}>
            <Text style={[styles.badge, styles[r.status]]}>{WORD[r.status]}</Text>
            <View style={styles.rowBody}>
              <Text style={styles.label}>{r.label}</Text>
              {r.detail ? <Text style={styles.detail} selectable>{r.detail}</Text> : null}
            </View>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.h2}>Try the engine: address</Text>
        <Text style={styles.hint}>Paste any Stellar address. The engine says what it is, or what is wrong with it.</Text>
        <TextInput
          style={[styles.input, styles.inputTall]} value={address} onChangeText={setAddress}
          placeholder="G… or C…" placeholderTextColor="#7E8BA3" accessibilityLabel="Address"
          autoCapitalize="characters" autoCorrect={false} spellCheck={false} multiline
        />
        {address.trim() === '' ? null : parsedAddress.ok ? (
          <View>
            <Text style={styles.good}>{parsedAddress.kind === 'account' ? 'Account address (G)' : 'Contract address (C): a smart account or a token'}</Text>
            <Text style={styles.detail}>Short form: {truncateMiddle(parsedAddress.text)}</Text>
            <Text style={styles.mono} selectable>{inGroups(parsedAddress.text).join(' ')}</Text>
          </View>
        ) : (
          <Text style={styles.bad}>{parsedAddress.message}</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.h2}>Try the engine: amount</Text>
        <Text style={styles.hint}>Type an amount of {xlm.symbol}. It has {xlm.decimals} decimals.</Text>
        <TextInput
          style={styles.input} value={amount} onChangeText={setAmount}
          placeholder="0.00" placeholderTextColor="#7E8BA3" accessibilityLabel="Amount"
          inputMode="decimal" autoCorrect={false}
        />
        {amount.trim() === '' ? null : parsedAmount.ok ? (
          <View>
            <Text style={styles.good}>{formatUnits(parsedAmount.units, xlm.decimals)} {xlm.symbol}</Text>
            <Text style={styles.detail}>Shown with two decimals: {formatUnits(parsedAmount.units, xlm.decimals, { minFraction: 2, maxFraction: 2 })}</Text>
            <Text style={styles.detail}>Smallest units: {parsedAmount.units.toString()}</Text>
          </View>
        ) : (
          <Text style={styles.bad}>{parsedAmount.message}</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.h2}>Verdict</Text>
        <Text style={styles.verdict}>{verdict}</Text>
        <Text style={styles.report} selectable>{report}</Text>
        <Pressable accessibilityRole="button" onPress={copyReport} style={styles.button}>
          <Text style={styles.buttonText}>Copy report</Text>
        </Pressable>
        {note ? <Text style={styles.hint}>{note}</Text> : null}
      </View>

      <Text style={styles.foot}>Test build. Not audited, use at your own risk. Not associated with the Stellar Development Foundation (SDF).</Text>
    </ScrollView>
  );
}

const INK = '#0B1426';
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: INK },
  content: { padding: 20, paddingBottom: 48, width: '100%', maxWidth: 760, alignSelf: 'center' },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kicker: { color: '#9AA7BD', fontSize: 12, fontWeight: '600', letterSpacing: 1.2 },
  marker: { color: '#FFD479', backgroundColor: '#4A3A12', fontSize: 11, fontWeight: '700', letterSpacing: 1, paddingVertical: 3, paddingHorizontal: 8, borderRadius: 6, overflow: 'hidden' },
  h1: { color: '#F3F5F9', fontSize: 28, fontWeight: '700', marginTop: 8 },
  lead: { color: '#B9C3D6', fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: 8 },
  card: { backgroundColor: '#111D36', borderColor: '#22314F', borderWidth: 1, borderRadius: 14, padding: 16, marginTop: 16 },
  h2: { color: '#F3F5F9', fontSize: 17, fontWeight: '700' },
  hint: { color: '#9AA7BD', fontSize: 13, lineHeight: 19, marginTop: 6 },
  input: { color: '#F3F5F9', backgroundColor: INK, borderColor: '#33466B', borderWidth: 1, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 12, marginTop: 12, marginBottom: 10, fontSize: 16, minHeight: 48 },
  inputTall: { minHeight: 96 },
  good: { color: '#5FE0A2', fontSize: 15, fontWeight: '600' },
  bad: { color: '#FF8A98', fontSize: 14, lineHeight: 20 },
  mono: { color: '#B9C3D6', fontSize: 13, lineHeight: 20, marginTop: 4, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined },
  button: { backgroundColor: '#22314F', borderRadius: 10, paddingVertical: 12, paddingHorizontal: 16, marginTop: 12, alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', marginTop: 12 },
  rowBody: { flex: 1, marginLeft: 10 },
  badge: { width: 48, textAlign: 'center', fontSize: 11, fontWeight: '700', paddingVertical: 3, borderRadius: 6, overflow: 'hidden', alignSelf: 'flex-start' },
  ok: { backgroundColor: '#123D2A', color: '#5FE0A2' },
  fail: { backgroundColor: '#4A1620', color: '#FF8A98' },
  warn: { backgroundColor: '#4A3A12', color: '#FFD479' },
  label: { color: '#F3F5F9', fontSize: 14, fontWeight: '600' },
  detail: { color: '#B9C3D6', fontSize: 13, lineHeight: 18, marginTop: 2 },
  verdict: { color: '#F3F5F9', fontSize: 15, fontWeight: '600', marginTop: 8 },
  report: { color: '#B9C3D6', fontSize: 12, lineHeight: 17, marginTop: 8, padding: 12, backgroundColor: INK, borderRadius: 8, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined },
  foot: { color: '#7E8BA3', fontSize: 12, lineHeight: 17, marginTop: 14 },
});
