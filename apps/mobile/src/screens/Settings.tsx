// The screen the app calls "Security": the keys that can use the wallet, and its spending limits. Adding a recovery code,
// another passkey or a post-quantum key, removing a key and setting or removing a limit are all changes to the wallet's own rules.
// Each is reviewed and confirmed like a payment, and afterwards the rules are read again from
// the network and compared with what the review promised.
import { Fragment, useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import {
  LEDGERS_PER_DAY, TESTNET, checkAmount, describeCall, explorerLink, formatUnits, nativeToken, periodWords, signerKey, truncateMiddle,
  worstLevel,
} from '@jayx/core';
import type { NewPasskey, RuleChanges, RuleChangesState, RuleSigner, TokenInfo, TokenLimit, Wallet, WalletKey } from '@jayx/core';
import { forgetRecoveredHere, ruleChangesOf } from '../wallet';
import { useBackLock } from '../back';
import { useKeys } from '../useKeys';
import { useLimits } from '../useLimits';
import { AmountField } from '../NumberPad';
import { AddCode } from './AddCode';
import { AddPasskey } from './AddPasskey';
import { PostQuantum } from './PostQuantum';
import {
  Body, Button, Card, Check, ErrorNotice, Heading, Hint, Notice, Problem, Progress, RiskNote, Row, Screen, TextButton, Title,
} from '../ui';

const IDLE: RuleChangesState = {
  phase: 'idle', prepared: null, result: null, error: null, refreshed: false, verifying: false, finding: null, verifyError: null,
};

// Network fees are always counted in the network's own token.
const feeToken = nativeToken(TESTNET);

type Step = 'list' | 'amount' | 'code' | 'passkey' | 'change';
/** What the change under review is about. It decides a few sentences around the review. */
type Subject = 'limit' | 'code' | 'passkey' | 'key' | 'post-quantum' | 'rule';

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The label of the button that starts taking a key off the wallet. */
function removeLabel(key: WalletKey): string {
  if (key.kind === 'code') return 'Remove the recovery code';
  if (key.kind === 'post-quantum') return `Remove the post-quantum key (rule ${key.rules.map((rule) => rule.id).join(', ')})`;
  const rules = `rule ${key.rules.map((rule) => rule.id).join(', ')}`;
  return key.kind === 'passkey' ? `Remove the other passkey (${rules})` : `Remove the key on ${rules}`;
}

/** "5 XLM within about a day. 3 XLM is left right now." */
function limitLine(item: TokenLimit): string {
  const limit = item.limit;
  if (!limit) return 'No limit.';
  const symbol = item.token.symbol;
  const amount = (units: bigint) => `${formatUnits(units, item.token.decimals)} ${symbol}`;
  return `At most ${amount(limit.limit)} within ${periodWords(limit.periodLedgers)}. ${amount(limit.left)} is left right now.`;
}

export function Settings({ wallet, onClose, only }: {
  wallet: Wallet; onClose: () => void;
  /** Shows one part in place of the whole list: the post-quantum key, which the wallet panel opens by itself. */
  only?: 'post-quantum';
}) {
  const [step, setStep] = useState<Step>('list');
  const [token, setToken] = useState<TokenInfo>(feeToken);
  const [amount, setAmount] = useState('');
  const [read, setRead] = useState(false);
  const [details, setDetails] = useState(false);
  const [subject, setSubject] = useState<Subject>('limit');
  // The key that is being taken off the wallet, rule by rule.
  const [removing, setRemoving] = useState<string | null>(null);
  // A passkey that was made on this visit and is not a key of the wallet yet.
  const [spare, setSpare] = useState<NewPasskey | null>(null);
  const { limits, state: held } = useLimits(wallet.address);
  const { keys, state: owned } = useKeys(wallet.address);

  // Whoever opens Settings has seen where the keys are. The pointer on Home is no longer needed.
  useEffect(() => { forgetRecoveredHere(wallet.address); }, [wallet.address]);

  // One flow for rule changes for as long as this screen is open. A confirmed change is followed by a fresh read of the keys and the limits.
  const [changes, setChanges] = useState<RuleChanges | null>(null);
  useEffect(() => {
    if (!limits || !keys) return;
    const made = ruleChangesOf(wallet.address, () => { void limits.refresh(); void keys.refresh(); });
    setChanges(made);
    return () => { made.dispose(); setChanges(null); };
  }, [wallet.address, limits, keys]);
  const subscribe = useCallback((listener: () => void) => (changes ? changes.subscribe(listener) : () => {}), [changes]);
  const getState = useCallback(() => (changes ? changes.getState() : IDLE), [changes]);
  const state = useSyncExternalStore(subscribe, getState, getState);

  // The second look reads the rules again. Read the limits once more after it, so the list is current.
  const verified = state.finding !== null || state.verifyError !== null;
  useEffect(() => { if (verified) { void limits?.refresh(); void keys?.refresh(); } }, [verified, limits, keys]);

  // Once the network has confirmed it, the new passkey is a key of the wallet and no longer a spare one.
  const added = state.phase === 'done' && subject === 'passkey';
  useEffect(() => { if (added) setSpare(null); }, [added]);

  const amountCheck = checkAmount(amount, token, null);
  const prepared = state.prepared;
  const busy = state.phase === 'signing' || state.phase === 'submitting';
  useBackLock(busy || state.phase === 'preparing');
  const worst = prepared ? worstLevel(prepared.risks) : null;

  function start() {
    setRead(false);
    setDetails(false);
    setStep('change');
  }

  function askSet(which: TokenInfo) {
    setToken(which);
    setAmount('');
    setStep('amount');
  }

  function reviewSet() {
    if (!changes || !amountCheck.ok) return;
    setSubject('limit');
    start();
    void changes.prepare({ type: 'set-limit', token, units: amountCheck.units, periodLedgers: LEDGERS_PER_DAY });
  }

  function reviewRemove(which: TokenInfo) {
    if (!changes) return;
    setToken(which);
    setSubject('limit');
    start();
    void changes.prepare({ type: 'remove-limit', token: which });
  }

  /** The code was shown and typed back. Its public half goes to the review. */
  function reviewCode(key: RuleSigner) {
    if (!changes) return;
    setSubject('code');
    start();
    void changes.prepare({ type: 'add-code', key });
  }

  /** A new passkey was made. It goes to the review, which the passkey that is signed in confirms. */
  function reviewPasskey(key: RuleSigner) {
    if (!changes) return;
    setSubject('passkey');
    start();
    void changes.prepare({ type: 'add-passkey', key });
  }

  /** A post-quantum key was made and kept by this browser. It goes to the review, which the passkey confirms. */
  function reviewPostQuantum(key: RuleSigner) {
    if (!changes) return;
    setSubject('post-quantum');
    start();
    void changes.prepare({ type: 'add-post-quantum', key });
  }

  /** One rule goes, named by its number. */
  function reviewRule(ruleId: number) {
    if (!changes) return;
    setSubject('rule');
    start();
    void changes.prepare({ type: 'remove-rule', ruleId });
  }

  /** Taking a key off the wallet: one rule at a time, limits first, its way in last. */
  function reviewRemoval(key: WalletKey) {
    const next = key.removal?.[0];
    if (!changes || next === undefined) return;
    setSubject('key');
    setRemoving(signerKey(key.signer));
    start();
    void changes.prepare({ type: 'remove-rule', ruleId: next });
  }

  function back() {
    changes?.reset();
    setRemoving(null);
    setStep('list');
  }

  function readAgain() {
    void limits?.refresh();
    void keys?.refresh();
  }

  if (step === 'list' && only === 'post-quantum') {
    return <PostQuantum wallet={wallet} canChange={changes !== null && !owned.refreshing} onAdd={reviewPostQuantum} onRemove={reviewRule} onClose={onClose} />;
  }

  if (step === 'list') {
    return (
      <Screen foot={<Button label="Back to the wallet" kind="quiet" onPress={onClose} />}>
        <Title>Security</Title>
        <Card>
          <Heading>Ways into this wallet</Heading>
          <Body>Every key listed here can use this wallet. The list is read from the wallet's own rules on the network, not from this app's memory.</Body>
          {owned.error ? <ErrorNotice error={owned.error} /> : null}
          {owned.status === 'loading' && !owned.error ? <Progress>Reading the wallet's keys from the test network.</Progress> : null}
          {owned.keys.map((key) => (
            <Fragment key={signerKey(key.signer)}>
              <Row label={key.label.toUpperCase()}>{key.can.map(capital).join('\n')}</Row>
              {!key.mine && key.removal && key.removal.length > 0 ? (
                <Button label={removeLabel(key)} disabled={!changes || owned.refreshing} onPress={() => reviewRemoval(key)} />
              ) : null}
              {!key.mine && !key.removal ? <Hint>This key shares a rule with another key. This app does not take such a rule apart.</Hint> : null}
            </Fragment>
          ))}
          {owned.status === 'ready' && owned.waysIn === 1 ? (
            <Hint>One key opens this wallet. If the device that holds it is lost, the wallet is lost with it. A recovery code is a second key that you keep on paper.</Hint>
          ) : null}
          {owned.status === 'ready' && !owned.hasCode ? (
            <Button label="Add a recovery code" kind={owned.waysIn === 1 ? 'primary' : 'secondary'} disabled={!changes || owned.refreshing} onPress={() => setStep('code')} />
          ) : null}
          {owned.status === 'ready' ? (
            <Button label="Add another passkey" disabled={!changes || owned.refreshing} onPress={() => setStep('passkey')} />
          ) : null}
          {owned.status === 'ready' ? (
            <Hint>
              {owned.hasCode ? 'To replace the recovery code, remove it and add a new one. ' : ''}The passkey you are signed in with cannot be removed from here. A key is removed one rule at a time, each with its own review.
            </Hint>
          ) : null}
        </Card>
        <Card>
          <Heading>Spending limits</Heading>
          <Body>
            A limit is kept by the wallet's own contract on the network, not by this app. A payment from this wallet that would go over it is refused there.
          </Body>
          <Hint>
            It guards against a mistake and against software that asks for more than you meant. It is not a lock: whoever holds your passkey can remove a limit the same way you set it.
          </Hint>
          {held.error ? <ErrorNotice error={held.error} /> : null}
          {held.status === 'loading' && !held.error ? <Progress>Reading the wallet's rules from the test network.</Progress> : null}
          {held.items.map((item) => (
            <Row key={item.token.contract} label={item.token.symbol}>{limitLine(item)}</Row>
          ))}
          {held.items.map((item) => (item.limit
            ? <Button key={item.token.contract} label={`Remove the ${item.token.symbol} limit`} disabled={!changes || held.refreshing} onPress={() => reviewRemove(item.token)} />
            : <Button key={item.token.contract} label={`Set a limit for ${item.token.symbol}`} disabled={!changes || held.refreshing} onPress={() => askSet(item.token)} />
          ))}
          {held.status === 'ready' ? <Hint>To change a limit, remove it and set a new one. Counting then starts again.</Hint> : null}
        </Card>
        <Button label="Read again" kind="quiet" disabled={held.refreshing || owned.refreshing} busy={held.refreshing || owned.refreshing} onPress={readAgain} />
      </Screen>
    );
  }

  if (step === 'amount') {
    return (
      <Screen foot={<Button label="Cancel" kind="quiet" onPress={back} />}>
        <Title>Set a limit</Title>
        <Hint>The most that payments of {token.symbol} from this wallet may add up to within {periodWords(LEDGERS_PER_DAY)}.</Hint>
        <Card>
          <AmountField label={`Limit in ${token.symbol}`} value={amount} onChangeText={setAmount} decimals={token.decimals} placeholder="0" autoFocus />
          <Hint>
            The period is counted in ledgers of the network, {LEDGERS_PER_DAY.toLocaleString('en-US')} of them, which is about a day. It moves along: each payment stops counting about a day after it was made.
          </Hint>
          {!amountCheck.ok && amountCheck.problem !== 'empty' ? <Problem>{amountCheck.message}</Problem> : null}
          <Button label="Review" kind="primary" disabled={!amountCheck.ok || !changes} onPress={reviewSet} />
        </Card>
      </Screen>
    );
  }

  if (step === 'code') return <AddCode wallet={wallet} onReady={reviewCode} onCancel={back} />;
  if (step === 'passkey') return <AddPasskey wallet={wallet} spare={spare} onMade={setSpare} onReady={reviewPasskey} onCancel={back} />;

  // The change itself: being prepared, ready for review, being signed and sent, done, or failed.
  if (state.phase === 'done' && state.result && prepared) {
    const hash = state.result.hash;
    const finding = state.finding;
    // A key that was on several rules is still there after the first one went.
    const gone = prepared.change.type === 'remove-rule' ? prepared.change.id : null;
    const rest = subject === 'key' && removing && verified && !owned.refreshing
      ? owned.keys.find((key) => signerKey(key.signer) === removing && key.removal && key.removal.length > 0 && key.removal[0] !== gone) ?? null
      : null;
    return (
      <Screen foot={<Button label="Done" kind={rest ? 'secondary' : 'primary'} onPress={back} />}>
        <Title>Changed</Title>
        <Body>{prepared.effect}</Body>
        <Hint>Confirmed on the test network in ledger {state.result.ledger}.</Hint>
        <Card>
          {state.verifying ? <Progress>Reading the wallet's rules again, to compare them with what you reviewed.</Progress> : null}
          {finding && finding.ok ? <Notice>The wallet's rules on the network are as the review said.</Notice> : null}
          {finding && !finding.ok ? (
            <RiskNote risk={{
              code: 'does-not-match', level: 'block',
              title: 'The wallet\'s rules on the network differ from what you reviewed.',
              detail: `${finding.differences.join(' ')} Look at the rules below and remove what you did not ask for.`,
            }} />
          ) : null}
          {state.verifyError ? (
            <>
              <Hint>The change is confirmed, but the rules could not be read again to compare them.</Hint>
              <ErrorNotice error={state.verifyError} />
            </>
          ) : null}
          {subject === 'code' && (!finding || finding.ok) ? (
            <Notice>The code you wrote down now opens this wallet. Keep it offline, together with the wallet's address.</Notice>
          ) : null}
          {subject === 'passkey' && (!finding || finding.ok) ? (
            <Notice>The new passkey now opens this wallet. To use it, open this site on the device that holds it and press Sign in. It starts with no spending limits.</Notice>
          ) : null}
          {subject === 'post-quantum' && (!finding || finding.ok) ? (
            <Notice>The post-quantum key is in place. Payments from this browser now carry both signatures, except for a token with a spending limit.</Notice>
          ) : null}
          {rest ? (
            <>
              <Hint>That key is still on the wallet: {rest.can.join(', ')}. It is off the wallet once every one of its rules is removed.</Hint>
              <Button label="Remove its next rule" kind="primary" onPress={() => reviewRemoval(rest)} />
            </>
          ) : null}
          <Button label="View on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'tx', hash))} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen foot={state.phase === 'failed' ? <Button label={only ? 'Back' : 'Back to the settings'} kind="primary" onPress={() => { readAgain(); back(); }} /> : <Button label="Cancel" kind="quiet" disabled={busy} onPress={back} />}>
      <Title>{state.phase === 'failed' ? 'Not changed' : 'Review the change'}</Title>
      {state.phase === 'failed' ? null : <Hint>Check it, then confirm with your passkey.</Hint>}

      {state.phase === 'failed' && state.error ? <ErrorNotice error={state.error} /> : null}

      {state.phase === 'preparing' || state.phase === 'idle' ? (
        <Card>
          {state.error ? <ErrorNotice error={state.error} /> : null}
          <Progress>
            {state.error ? 'Getting the change ready again. This takes a few seconds.' : 'Reading the wallet\'s rules and asking the network what this change would do. This takes a few seconds.'}
          </Progress>
        </Card>
      ) : null}

      {state.phase === 'failed' && (state.error?.kind === 'not-confirmed' || subject === 'code' || subject === 'passkey' || subject === 'post-quantum') ? (
        <Card>
          {state.error?.kind === 'not-confirmed' ? (
            <>
              <Hint>Look at the wallet's latest activity before you try again. If the change is listed there, it went through.</Hint>
              <Button label="View the wallet on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))} />
            </>
          ) : null}
          {subject === 'code' ? (
            <Hint>The code you wrote down was not added to the wallet. It opens nothing: destroy that copy. Start again to get a new code.</Hint>
          ) : null}
          {subject === 'post-quantum' ? (
            <Hint>The key that was made stays in this browser, unused. Press "Add it to the wallet" to go on with it, or drop it there.</Hint>
          ) : null}
          {subject === 'passkey' ? (
            <Hint>The passkey that was made is not a key of the wallet. Press "Add another passkey" again to go on with it. If you leave it, it stays on its device, unused.</Hint>
          ) : null}
        </Card>
      ) : null}

      {prepared && (state.phase === 'ready' || busy) ? (
        <>
          <Card>
            <Heading>What changes</Heading>
            <Body>{prepared.effect}</Body>
            <Row label="AFTER THIS, THE WALLET CAN BE OPENED BY">{prepared.waysIn.length > 0 ? prepared.waysIn.join('\n') : 'Nobody'}</Row>
            <Row label="NETWORK FEE">Free for you</Row>
            <Hint>Nothing is sent or moved. Only the wallet's own rules change.</Hint>
            <TextButton label={details ? 'Hide details' : 'Details'} onPress={() => setDetails(!details)} />
            {details ? (
              <>
                <Row label="THE CALL, AS THE NETWORK PREVIEWED IT">{prepared.summary.call ? describeCall(prepared.summary.call) : 'Not a contract call'}</Row>
                <Row label="YOUR PASSKEY APPROVES">{prepared.summary.approvals.length > 0 ? prepared.summary.approvals.join('\n') : 'Nothing'}</Row>
                <Row label="SIGNED UNDER">Rule {prepared.ruleId} of wallet {truncateMiddle(wallet.address)}</Row>
                <Row label="FEE PAID BY">
                  The {prepared.feePaidBy === 'development' ? 'test fee account' : 'sponsor'}, about {formatUnits(prepared.resourceFee, feeToken.decimals)} {feeToken.symbol}
                </Row>
                <Row label="SIGNATURE VALID UNTIL">Ledger {prepared.expiresAtLedger}, about five minutes after the review was made</Row>
              </>
            ) : null}
          </Card>

          {prepared.risks.map((risk) => <RiskNote key={risk.code} risk={risk} />)}

          <Card>
            {/* Messages about the last attempt sit next to the button, where the person is looking. */}
            {state.error ? <ErrorNotice error={state.error} /> : null}
            {state.refreshed ? <Notice>The review was out of date and has been prepared again. Check it and confirm once more.</Notice> : null}
            {prepared.blocked ? (
              <Hint>This change cannot be confirmed. Go back and start again.</Hint>
            ) : (
              <>
                {worst === 'caution' ? <Check label="I have read the cautions." checked={read} onChange={setRead} disabled={busy} /> : null}
                {subject === 'passkey' && state.phase === 'ready' ? (
                  <Hint>Your device now asks for the passkey you are signed in with, not for the new one.</Hint>
                ) : null}
                {state.phase === 'ready' ? (
                  // Nothing may run between the press and confirm(): it opens the device prompt.
                  <Button label="Confirm with passkey" kind="primary" disabled={worst === 'caution' && !read} onPress={() => void changes?.confirm()} />
                ) : null}
              </>
            )}
            {state.phase === 'signing' ? <Progress>Waiting for your device.</Progress> : null}
            {state.phase === 'submitting' ? <Progress>Signed. Sending to the network. This takes a few seconds. Keep this page open.</Progress> : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
