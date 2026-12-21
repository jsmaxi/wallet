// Settings: the wallet's spending limits. Setting or removing one is a change to the wallet's
// own rules. It is reviewed and confirmed like a payment, and afterwards the rules are read
// again from the network and compared with what the review promised.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import {
  LEDGERS_PER_DAY, TESTNET, checkAmount, describeCall, explorerLink, formatUnits, nativeToken, periodWords, truncateMiddle, worstLevel,
} from '@jayx/core';
import type { RuleChanges, RuleChangesState, TokenInfo, TokenLimit, Wallet } from '@jayx/core';
import { ruleChangesOf } from '../wallet';
import { useLimits } from '../useLimits';
import {
  Body, Button, Card, Check, ErrorNotice, Field, Heading, Hint, Notice, Problem, Progress, RiskNote, Row, Screen, TextButton, Title,
} from '../ui';

const IDLE: RuleChangesState = {
  phase: 'idle', prepared: null, result: null, error: null, refreshed: false, verifying: false, finding: null, verifyError: null,
};

// Network fees are always counted in the network's own token.
const feeToken = nativeToken(TESTNET);

type Step = 'list' | 'amount' | 'change';

/** "5 XLM within about a day. 3 XLM is left right now." */
function limitLine(item: TokenLimit): string {
  const limit = item.limit;
  if (!limit) return 'No limit.';
  const symbol = item.token.symbol;
  const amount = (units: bigint) => `${formatUnits(units, item.token.decimals)} ${symbol}`;
  return `At most ${amount(limit.limit)} within ${periodWords(limit.periodLedgers)}. ${amount(limit.left)} is left right now.`;
}

export function Settings({ wallet, onClose }: { wallet: Wallet; onClose: () => void }) {
  const [step, setStep] = useState<Step>('list');
  const [token, setToken] = useState<TokenInfo>(feeToken);
  const [amount, setAmount] = useState('');
  const [read, setRead] = useState(false);
  const [details, setDetails] = useState(false);
  const { limits, state: held } = useLimits(wallet.address);

  // One flow for rule changes for as long as this screen is open. A confirmed change is followed by a fresh read of the limits.
  const [changes, setChanges] = useState<RuleChanges | null>(null);
  useEffect(() => {
    if (!limits) return;
    const made = ruleChangesOf(wallet.address, () => { void limits.refresh(); });
    setChanges(made);
    return () => { made.dispose(); setChanges(null); };
  }, [wallet.address, limits]);
  const subscribe = useCallback((listener: () => void) => (changes ? changes.subscribe(listener) : () => {}), [changes]);
  const getState = useCallback(() => (changes ? changes.getState() : IDLE), [changes]);
  const state = useSyncExternalStore(subscribe, getState, getState);

  // The second look reads the rules again. Read the limits once more after it, so the list is current.
  const verified = state.finding !== null || state.verifyError !== null;
  useEffect(() => { if (verified) void limits?.refresh(); }, [verified, limits]);

  const amountCheck = checkAmount(amount, token, null);
  const prepared = state.prepared;
  const busy = state.phase === 'signing' || state.phase === 'submitting';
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
    start();
    void changes.prepare({ type: 'set-limit', token, units: amountCheck.units, periodLedgers: LEDGERS_PER_DAY });
  }

  function reviewRemove(which: TokenInfo) {
    if (!changes) return;
    setToken(which);
    start();
    void changes.prepare({ type: 'remove-limit', token: which });
  }

  function back() {
    changes?.reset();
    setStep('list');
  }

  if (step === 'list') {
    return (
      <Screen>
        <Title>Settings</Title>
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
          <Button label="Read again" kind="quiet" disabled={held.refreshing} busy={held.refreshing} onPress={() => void limits?.refresh()} />
        </Card>
        <Button label="Back to the wallet" kind="quiet" onPress={onClose} />
      </Screen>
    );
  }

  if (step === 'amount') {
    return (
      <Screen>
        <Title>Set a limit</Title>
        <Hint>The most that payments of {token.symbol} from this wallet may add up to within {periodWords(LEDGERS_PER_DAY)}.</Hint>
        <Card>
          <Field label={`Limit in ${token.symbol}`} value={amount} onChangeText={setAmount} placeholder="0" decimal big autoFocus />
          <Hint>
            The period is counted in ledgers of the network, {LEDGERS_PER_DAY.toLocaleString('en-US')} of them, which is about a day. It moves along: each payment stops counting about a day after it was made.
          </Hint>
          {!amountCheck.ok && amountCheck.problem !== 'empty' ? <Problem>{amountCheck.message}</Problem> : null}
          <Button label="Review" kind="primary" disabled={!amountCheck.ok || !changes} onPress={reviewSet} />
          <Button label="Cancel" kind="quiet" onPress={back} />
        </Card>
      </Screen>
    );
  }

  // The change itself: being prepared, ready for review, being signed and sent, done, or failed.
  if (state.phase === 'done' && state.result && prepared) {
    const hash = state.result.hash;
    const finding = state.finding;
    return (
      <Screen>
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
          <Button label="Done" kind="primary" onPress={back} />
          <Button label="View on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'tx', hash))} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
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

      {state.phase === 'failed' ? (
        <Card>
          {state.error?.kind === 'not-confirmed' ? (
            <>
              <Hint>Look at the wallet's latest activity before you try again. If the change is listed there, it went through.</Hint>
              <Button label="View the wallet on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))} />
            </>
          ) : null}
          <Button label="Back to the settings" kind="primary" onPress={() => { void limits?.refresh(); back(); }} />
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
                {state.phase === 'ready' ? (
                  // Nothing may run between the press and confirm(): it opens the device prompt.
                  <Button label="Confirm with passkey" kind="primary" disabled={worst === 'caution' && !read} onPress={() => void changes?.confirm()} />
                ) : null}
              </>
            )}
            {state.phase === 'signing' ? <Progress>Waiting for your device.</Progress> : null}
            {state.phase === 'submitting' ? <Progress>Signed. Sending to the network. This takes a few seconds. Keep this page open.</Progress> : null}
            <Button label="Cancel" kind="quiet" disabled={busy} onPress={back} />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
