// Build check: shows that the app, the wallet engine (packages/core) and the Stellar libraries
// are bundled together, and lets you try the engine's address and amount rules.
// Test network only. Unaudited.
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Networks } from '@stellar/stellar-sdk';
import { SmartAccountKit } from 'smart-account-kit';
import {
  CORE_VERSION, TESTNET, STELLAR_DECIMALS,
  parseAddress, truncateMiddle, inGroups, parseAmount, formatUnits, explainError, nativeToken,
} from '@jayx/core';
import { useFieldLine } from '../fieldLine';
import { colors, fonts, radius, sizes, space, tones, weights } from '../theme';
import { Body, Button, Screen, Title } from '../ui';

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
  const addressLine = useFieldLine({ text: address });
  const amountLine = useFieldLine();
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
    <Screen foot={<Button label="Back" kind="quiet" onPress={onClose} />}>
      <Title>Build check</Title>
      <Body>Checks that this build is put together correctly. Nothing is sent and no wallet is created here.</Body>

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
          ref={addressLine.ref} onFocus={addressLine.onFocus} onBlur={addressLine.onBlur}
          style={[styles.input, ...addressLine.style]} value={address} onChangeText={setAddress}
          placeholder="G… or C…" placeholderTextColor={colors.dim} accessibilityLabel="Address"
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
          ref={amountLine.ref} onFocus={amountLine.onFocus} onBlur={amountLine.onBlur}
          style={[styles.input, ...amountLine.style]} value={amount} onChangeText={setAmount}
          placeholder="0.00" placeholderTextColor={colors.dim} accessibilityLabel="Amount"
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

    </Screen>
  );
}

const text = { fontFamily: fonts.text };
const styles = StyleSheet.create({
  card: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space.l, marginTop: space.xl },
  h2: { ...text, color: colors.text, fontSize: sizes.heading, fontWeight: weights.bold },
  hint: { ...text, color: colors.faint, fontSize: sizes.hint, lineHeight: 19, marginTop: 6 },
  input: { ...text, color: colors.text, marginTop: space.s, marginBottom: 10, fontSize: sizes.input, lineHeight: 22 },
  good: { ...text, color: tones.done.mark, fontSize: sizes.body, fontWeight: weights.strong },
  bad: { ...text, color: tones.stop.mark, fontSize: sizes.label, lineHeight: 20 },
  mono: { color: colors.soft, fontSize: sizes.hint, lineHeight: 20, marginTop: space.xs, fontFamily: fonts.mono },
  button: { backgroundColor: colors.button, borderRadius: radius.m, paddingVertical: space.m, paddingHorizontal: space.l, marginTop: space.m, alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  buttonText: { ...text, color: colors.buttonText, fontSize: sizes.body, fontWeight: weights.strong },
  row: { flexDirection: 'row', marginTop: space.m },
  rowBody: { flex: 1, marginLeft: 10 },
  badge: { ...text, width: 48, textAlign: 'center', fontSize: sizes.tiny, fontWeight: weights.bold, paddingVertical: 3, borderRadius: radius.s, overflow: 'hidden', alignSelf: 'flex-start' },
  ok: { backgroundColor: tones.done.ground, color: tones.done.mark },
  // On the page's own ground: red words keep their contrast there in both schemes.
  fail: { backgroundColor: colors.ink, color: tones.stop.mark },
  warn: { backgroundColor: tones.caution.ground, color: tones.caution.mark },
  label: { ...text, color: colors.text, fontSize: sizes.label, fontWeight: weights.strong },
  detail: { ...text, color: colors.soft, fontSize: sizes.hint, lineHeight: 18, marginTop: 2 },
  verdict: { ...text, color: colors.text, fontSize: sizes.body, fontWeight: weights.strong, marginTop: space.s },
  report: { color: colors.soft, fontSize: sizes.small, lineHeight: 17, marginTop: space.s, padding: space.m, backgroundColor: colors.ink, borderRadius: radius.s, fontFamily: fonts.mono },
});
