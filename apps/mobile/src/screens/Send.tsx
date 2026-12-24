// Send: who to pay, how much, a review built from the network's preview, the passkey, the result.
// The screen only shows what the engine's pipeline produced. It decides nothing about the payment itself.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import {
  TESTNET, checkAmount, checkRecipient, explorerLink, formatUnits, inGroups, nativeToken, parseAddress, periodWords, sponsorPaysToken, tokenOrigin, truncateMiddle, wholeBalanceText,
  worstLevel,
} from '@jayx/core';
import type { Pipeline, PipelineState, RecipientKind, TokenInfo, Wallet } from '@jayx/core';
import { feesPaidBy, lastPasskeyRequestAt, paidAddresses, pipelineOf } from '../wallet';
import { useBackLock } from '../back';
import { useContacts } from '../contacts';
import { useBalances } from '../useBalances';
import { useTokens } from '../tokenList';
import { OtherWallets, PayingWallet } from '../WalletList';
import { useLimits } from '../useLimits';
import { AmountField } from '../NumberPad';
import {
  Amount, Button, Card, Check, Choice, ErrorNotice, Field, Heading, Hint, Mono, Notice, Problem, Progress, RiskNote, Row, Screen, TextButton, Title,
} from '../ui';

const IDLE: PipelineState = {
  phase: 'idle', prepared: null, result: null, error: null, refreshed: false, verifying: false, finding: null, verifyError: null,
};

const RECIPIENT: Record<RecipientKind, string> = {
  'account': 'An existing account',
  'missing-account': 'An account that does not exist yet',
  'memo-account': 'An account that needs a memo with every payment',
  'wallet': 'An existing smart wallet, the same kind as yours',
  'token': 'A token contract',
  'contract': 'A contract the wallet does not recognise',
  'missing-contract': 'A contract address with nothing at it yet',
  'unknown': 'Could not be checked',
};

type Step = 'recipient' | 'amount' | 'payment';

// Network fees are always counted in the network's own token, whatever token is sent.
const feeToken = nativeToken(TESTNET);
const nowMs = (): number => globalThis.performance.now();

/** A payment that was read out of a pasted transaction. It starts at the review, with nothing taken on trust. */
export type PastedPayment = { to: string; token: TokenInfo; units: bigint };

export function Send({ wallet, onClose, pasted }: { wallet: Wallet; onClose: () => void; pasted?: PastedPayment }) {
  const [step, setStep] = useState<Step>(pasted ? 'payment' : 'recipient');
  const [to, setTo] = useState(pasted ? pasted.to : '');
  const [amount, setAmount] = useState(pasted ? formatUnits(pasted.units, pasted.token.decimals, { group: '' }) : '');
  const [token, setToken] = useState<TokenInfo>(pasted ? pasted.token : feeToken);
  const [pasteNote, setPasteNote] = useState('');
  const [secretNote, setSecretNote] = useState('');
  const [read, setRead] = useState(false);
  const [details, setDetails] = useState(false);
  const [timing, setTiming] = useState<{ prepareMs: number | null; promptMs: number | null }>({ prepareMs: null, promptMs: null });
  const [recent] = useState(() => paidAddresses(wallet.address).slice(0, 4));
  // The person's own names for addresses. They help to find an address. They take no part in the checks.
  const saved = useContacts();
  const savedAs = (address: string): string | null => saved.find((contact) => contact.address === address)?.name ?? null;
  const pickable = saved.filter((contact) => contact.address !== wallet.address);
  const [allContacts, setAllContacts] = useState(false);

  // One pipeline for as long as this screen is open.
  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  useEffect(() => {
    const made = pipelineOf(wallet.address);
    setPipeline(made);
    return () => { made.dispose(); setPipeline(null); };
  }, [wallet.address]);
  const subscribe = useCallback((listener: () => void) => (pipeline ? pipeline.subscribe(listener) : () => {}), [pipeline]);
  const getState = useCallback(() => (pipeline ? pipeline.getState() : IDLE), [pipeline]);
  const state = useSyncExternalStore(subscribe, getState, getState);

  const { balances: balanceStore, funds } = useBalances(wallet.address);
  // The tokens that can be chosen: the wallet's list without the hidden ones.
  const tokenList = useTokens(wallet.address);
  const choices = tokenList.shown;
  const heldOf = (which: TokenInfo): bigint | null =>
    (funds.status === 'ready' ? funds.items.find((item) => item.token.contract === which.contract)?.units ?? null : null);
  const held = heldOf(token);
  // What the wallet's spending limit leaves for this token. Null: no limit, or not read yet.
  const { limits: limitStore, state: limits } = useLimits(wallet.address);
  const limit = limits.items.find((item) => item.token.contract === token.contract)?.limit ?? null;
  // The most one payment can be right now: the balance, or what is left of the limit when that is less.
  const most = held !== null && limit && limit.left < held ? limit.left : held;

  // Start with the first token the wallet holds any of. After that the choice is the person's.
  const tokenSettled = useRef(pasted !== undefined);
  useEffect(() => {
    if (tokenSettled.current || funds.status !== 'ready') return;
    tokenSettled.current = true;
    const first = funds.items.find((item) => item.units > 0n && !tokenList.hidden.includes(item.token.contract));
    if (first) setToken(first.token);
  }, [funds.status, funds.items]);

  function chooseToken(contract: string) {
    const picked = choices.find((item) => item.contract === contract);
    if (!picked || picked.contract === token.contract) return;
    tokenSettled.current = true;
    setToken(picked);
    setAmount(''); // an amount typed for one token is not carried over to another
  }

  const recipient = checkRecipient(to, wallet.address);
  const amountCheck = checkAmount(amount, token, held);
  const prepared = state.prepared;
  const busy = state.phase === 'signing' || state.phase === 'submitting';
  useBackLock(busy || state.phase === 'preparing');
  const worst = prepared ? worstLevel(prepared.risks) : null;

  // A payment that went through, or one the contract refused, changes what the limit leaves. Read it again.
  const settled = state.phase === 'done' || state.phase === 'failed';
  useEffect(() => { if (settled) void limitStore?.refresh(); }, [settled, limitStore]);
  // It changes the balance too. Read here, the first screen has the new figure the moment it comes back.
  useEffect(() => { if (settled) void balanceStore?.refresh(); }, [settled, balanceStore]);

  // How long Prepare took, from the press to "ready".
  const prepareStarted = useRef<number | null>(null);
  useEffect(() => {
    if (state.phase === 'ready' && prepareStarted.current !== null) {
      const took = nowMs() - prepareStarted.current;
      prepareStarted.current = null;
      setTiming((old) => ({ ...old, prepareMs: took }));
    }
  }, [state.phase]);

  // A secret key must never stay on the screen or in memory: the field is emptied at once.
  function onRecipientText(text: string) {
    const parsed = parseAddress(text);
    if (!parsed.ok && parsed.problem === 'secret-key') {
      setTo('');
      setSecretNote(`${parsed.message} The field was emptied.`);
    } else {
      setTo(text);
      if (text.trim() !== '') setSecretNote('');
    }
    setPasteNote('');
  }

  async function paste() {
    try {
      const text: unknown = await (globalThis as any).navigator.clipboard.readText();
      onRecipientText(typeof text === 'string' ? text.trim() : '');
    } catch {
      setPasteNote('The clipboard could not be read. Paste into the field instead.');
    }
  }

  function review(pastLimit: boolean) {
    if (!pipeline || !recipient.ok || !amountCheck.ok) return;
    prepareStarted.current = nowMs();
    setTiming({ prepareMs: null, promptMs: null });
    setDetails(false);
    setRead(false); // a new review starts unread
    setStep('payment');
    void pipeline.prepare(pastLimit
      ? { token, to: recipient.address, units: amountCheck.units, pastLimit: true }
      : { token, to: recipient.address, units: amountCheck.units });
  }
  const onReview = () => review(false);

  // A pasted payment goes straight to the review, once, as soon as the pipeline exists.
  const pastedStarted = useRef(false);
  useEffect(() => {
    if (!pasted || !pipeline || pastedStarted.current) return;
    pastedStarted.current = true;
    // What does not pass the checks of the first two steps is shown there, with the reason.
    if (!recipient.ok) setStep('recipient');
    else if (!amountCheck.ok) setStep('amount');
    else review(false);
  });

  function onConfirm() {
    if (!pipeline) return;
    const before = lastPasskeyRequestAt();
    const pressedAt = nowMs();
    // Nothing may run between the press and this call: it opens the device prompt.
    void pipeline.confirm();
    const requestedAt = lastPasskeyRequestAt();
    if (requestedAt !== null && requestedAt !== before) setTiming((old) => ({ ...old, promptMs: requestedAt - pressedAt }));
  }

  function change() {
    pipeline?.reset();
    setStep('amount');
  }

  function another() {
    pipeline?.reset();
    setTo('');
    setAmount('');
    setTiming({ prepareMs: null, promptMs: null });
    setStep('recipient');
  }

  if (step === 'recipient') {
    return (
      <Screen foot={<Button label="Cancel" kind="quiet" onPress={onClose} />}>
        <Title>Send</Title>
        <Hint>Step 1 of 3. Who to pay.</Hint>
        <Card>
          <Field label="Recipient address" value={to} onChangeText={onRecipientText} placeholder="G… or C…" tall />
          <TextButton label="Paste from the clipboard" onPress={() => void paste()} />
          {pasteNote ? <Hint>{pasteNote}</Hint> : null}
          {secretNote ? <Problem>{secretNote}</Problem> : null}
          {!recipient.ok && recipient.problem !== 'empty' ? <Problem>{recipient.message}</Problem> : null}
          {recipient.ok ? (
            <>
              <Hint>{recipient.kind === 'account' ? 'An account address.' : 'A contract address: a smart wallet or another contract.'} Compare the whole address with what you were given, not only its start and end.</Hint>
              <Mono>{inGroups(recipient.address).join(' ')}</Mono>
              {savedAs(recipient.address) !== null ? <Hint>In your contacts as {savedAs(recipient.address)}.</Hint> : null}
            </>
          ) : null}
          <Button label="Continue" kind="primary" disabled={!recipient.ok} onPress={() => setStep('amount')} />
        </Card>
        <OtherWallets wallet={wallet.address} onPick={onRecipientText} />
        {pickable.length > 0 ? (
          <Card>
            <Heading>Contacts</Heading>
            <Hint>Names you gave to addresses on this browser. Picking one fills in its address, which you still check.</Hint>
            {(allContacts ? pickable : pickable.slice(0, 5)).map((contact) => (
              <TextButton
                key={contact.address} icon="book"
                label={`${contact.name} · ${truncateMiddle(contact.address, 5, 4)}`} onPress={() => onRecipientText(contact.address)}
              />
            ))}
            {pickable.length > 5 && !allContacts ? <TextButton label={`Show all ${pickable.length}`} onPress={() => setAllContacts(true)} /> : null}
          </Card>
        ) : null}
        {recent.length > 0 ? (
          <Card>
            <Heading>Paid before</Heading>
            <Hint>Addresses this wallet has paid from this browser, the latest first.</Hint>
            {recent.map((address) => (
              <TextButton key={address} label={truncateMiddle(address, 8, 8)} onPress={() => onRecipientText(address)} />
            ))}
          </Card>
        ) : null}
      </Screen>
    );
  }

  if (step === 'amount') {
    return (
      <Screen foot={<Button label="Cancel" kind="quiet" onPress={onClose} />}>
        <Title>Send</Title>
        <Hint>Step 2 of 3. How much.</Hint>
        <Card>
          <Row label="TO">{recipient.ok ? truncateMiddle(recipient.address, 6, 6) : ''}</Row>
          <TextButton label="Change the recipient" onPress={() => setStep('recipient')} />
          {choices.length > 1 ? (
            <Choice
              label="Token" value={token.contract} onChange={chooseToken}
              options={choices.map((item) => {
                const has = heldOf(item);
                // A token the person added, or one that shares its code with another, says where it comes from.
                const origin = tokenOrigin(item, tokenList.all);
                const words = has === null ? item.name : `You have ${formatUnits(has, item.decimals)}`;
                return { value: item.contract, label: item.symbol, note: origin === null ? words : `${origin}. ${words}` };
              })}
            />
          ) : null}
          <AmountField key={`amount-${token.contract}`} label={`Amount in ${token.symbol}`} value={amount} onChangeText={setAmount} decimals={token.decimals} placeholder="0" autoFocus />
          <Hint>
            {held === null
              ? (funds.error ? 'The balance could not be read. The amount is checked again in the next step.' : 'Reading the balance.')
              : `Available: ${formatUnits(held, token.decimals)} ${token.symbol}. ${feesPaidBy === 'sponsor' && !sponsorPaysToken(token, 'transfer')
                ? 'The fee sponsor does not pay to send a custom contract\'s token, so the review will stop.'
                : 'The network fee is paid for you.'}`}
          </Hint>
          {limit ? (
            <Hint>
              Spending limit: {formatUnits(limit.left, token.decimals)} {token.symbol} of {formatUnits(limit.limit, token.decimals)} {token.symbol} is left, counted over {periodWords(limit.periodLedgers)}.
            </Hint>
          ) : null}
          {most !== null && most > 0n ? (
            <TextButton
              label={most === held ? 'Use the whole balance' : 'Use all that the limit allows'}
              onPress={() => setAmount(wholeBalanceText(most, token))}
            />
          ) : null}
          {!amountCheck.ok && amountCheck.problem !== 'empty' ? <Problem>{amountCheck.message}</Problem> : null}
          <Button label="Review" kind="primary" disabled={!recipient.ok || !amountCheck.ok || !pipeline} onPress={onReview} />
        </Card>
      </Screen>
    );
  }

  // The payment itself: being prepared, ready for review, being signed and sent, done, or failed.
  if (state.phase === 'done' && state.result && prepared) {
    const hash = state.result.hash;
    return (
      <Screen foot={<Button label="Done" kind="primary" onPress={onClose} />}>
        <Title>Sent</Title>
        <Amount value={formatUnits(prepared.intent.units, prepared.intent.token.decimals)} unit={prepared.intent.token.symbol} />
        <Hint>Confirmed on the test network in ledger {state.result.ledger}.</Hint>
        <Card>
          <Row label="TO">{truncateMiddle(prepared.intent.to, 6, 6)}</Row>
          <Mono>{inGroups(prepared.intent.to).join(' ')}</Mono>
          <Row label="NETWORK FEE">Free for you</Row>
          <Button label="View on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'tx', hash))} />
          <Button label="Send another" kind="quiet" onPress={another} />
          <TextButton label={details ? 'Hide details' : 'Details'} onPress={() => setDetails(!details)} />
          {details ? (
            <>
              <Row label="TRANSACTION">{truncateMiddle(hash, 8, 8)}</Row>
              {timing.prepareMs !== null ? <Hint>Preparing took {(timing.prepareMs / 1000).toFixed(1)} seconds.</Hint> : null}
              {timing.promptMs !== null ? <Hint>The passkey request reached the browser {timing.promptMs.toFixed(1)} ms after the press.</Hint> : null}
            </>
          ) : null}
        </Card>
      </Screen>
    );
  }

  return (
    <Screen foot={state.phase === 'failed' ? <Button label="Back to the wallet" kind="quiet" onPress={onClose} /> : <Button label="Cancel" kind="quiet" disabled={busy} onPress={onClose} />}>
      <Title>{state.phase === 'failed' ? 'Not sent' : 'Review'}</Title>
      {state.phase === 'failed' ? null : <Hint>Step 3 of 3. Check it, then confirm with your passkey.</Hint>}
      {pasted ? (
        <Notice>
          This payment was read out of a pasted transaction. Only the recipient, the token and the amount were taken from it. It is checked here like a payment you typed yourself.
        </Notice>
      ) : null}

      {state.phase === 'failed' && state.error ? <ErrorNotice error={state.error} /> : null}

      {state.phase === 'preparing' || state.phase === 'idle' ? (
        <Card>
          {/* After a closed or refused prompt the payment is prepared again. Say why, right here. */}
          {state.error ? <ErrorNotice error={state.error} /> : null}
          <Progress>
            {state.error ? 'Getting the payment ready again. This takes a few seconds.' : 'Asking the network what this payment would do. This takes a few seconds.'}
          </Progress>
        </Card>
      ) : null}

      {state.phase === 'failed' ? (
        <Card>
          {state.error?.kind === 'not-confirmed' ? (
            <>
              <Hint>Look at the wallet's latest activity before you send this again. If the payment is listed there, it went through.</Hint>
              <Button label="View the wallet on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))} />
            </>
          ) : null}
          {state.error?.safeToRetry ? (
            <Button label="Try again" kind="primary" disabled={!recipient.ok || !amountCheck.ok} onPress={onReview} />
          ) : null}
          <Button label="Change the payment" kind={state.error?.kind === 'not-confirmed' || state.error?.safeToRetry ? 'secondary' : 'primary'} onPress={change} />
        </Card>
      ) : null}

      {prepared && (state.phase === 'ready' || busy) ? (
        <>
          {prepared.summary.transfer ? (
            <>
              <Hint>YOU SEND</Hint>
              <Amount
                value={formatUnits(prepared.summary.transfer.units, prepared.summary.transfer.token?.decimals ?? 0)}
                unit={prepared.summary.transfer.token?.symbol ?? 'units of an unlisted token'}
              />
            </>
          ) : null}
          <Card>
            <PayingWallet wallet={wallet.address} />
            {prepared.summary.transfer ? (
              <>
                <Row label="TO">{truncateMiddle(prepared.summary.transfer.to, 6, 6)}</Row>
                <Mono>{inGroups(prepared.summary.transfer.to).join(' ')}</Mono>
                {savedAs(prepared.summary.transfer.to) !== null ? (
                  // A label the person typed. The address above is what gets paid.
                  <Row label="IN YOUR CONTACTS AS">{savedAs(prepared.summary.transfer.to)}</Row>
                ) : null}
              </>
            ) : (
              <Row label="WHAT IT DOES">The wallet cannot explain this transaction.</Row>
            )}
            <Row label="RECIPIENT IS">{RECIPIENT[prepared.recipient]}</Row>
            {prepared.rule?.together ? <Row label="SIGNED BY">Your passkey and this browser's post-quantum key, together</Row> : null}
            <Row label="NETWORK FEE">Free for you</Row>
            <Hint>These figures come from the network's own preview of the transaction, not from what was typed.</Hint>
            <TextButton label={details ? 'Hide details' : 'Details'} onPress={() => setDetails(!details)} />
            {details ? (
              <>
                <Row label="YOUR PASSKEY APPROVES">{prepared.summary.approvals.length > 0 ? prepared.summary.approvals.join('\n') : 'Nothing'}</Row>
                <Row label="FEE PAID BY">
                  The {prepared.feePaidBy === 'development' ? 'test fee account' : 'sponsor'}, about {formatUnits(prepared.resourceFee, feeToken.decimals)} {feeToken.symbol}
                </Row>
                <Row label="SIGNATURE VALID UNTIL">Ledger {prepared.expiresAtLedger}, about five minutes after the review was made</Row>
                {prepared.rule ? (
                  <Row label="SIGNED UNDER">
                    {prepared.rule.together
                      ? `Rule ${prepared.rule.id} of the wallet, which needs the passkey and the post-quantum key together. The fee shown is the preview's, made before the second signature was there, so the real one is a little higher`
                      : prepared.rule.limit
                      ? `Rule ${prepared.rule.id} of the wallet, which carries the spending limit: ${formatUnits(prepared.rule.limit.left, prepared.intent.token.decimals)} of ${formatUnits(prepared.rule.limit.limit, prepared.intent.token.decimals)} ${prepared.intent.token.symbol} left`
                      : `Rule ${prepared.rule.id} of the wallet, which has no spending limit`}
                  </Row>
                ) : null}
              </>
            ) : null}
          </Card>

          {prepared.risks.map((risk) => <RiskNote key={risk.code} risk={risk} />)}
          {/* The app stops a payment over the limit before the device prompt. The limit is not the app's, though:
              the wallet's contract enforces it. This sends the payment anyway, so that the contract's refusal can be seen. */}
          {state.phase === 'ready' && prepared.risks.some((risk) => risk.code === 'over-limit') ? (
            <Card>
              <Hint>
                The app stopped this before asking your device. The limit itself is kept by the wallet's contract on the network. You can sign this payment anyway and watch the contract refuse it. Nothing will be sent.
              </Hint>
              <TextButton label="Let the contract refuse it" onPress={() => review(true)} />
            </Card>
          ) : null}

          <Card>
            {/* Messages about the last attempt sit next to the button, where the person is looking. */}
            {state.error ? <ErrorNotice error={state.error} /> : null}
            {state.refreshed ? <Notice>The review was out of date and has been prepared again. Check it and confirm once more.</Notice> : null}
            {prepared.blocked ? (
              <Hint>This payment cannot be confirmed. Change it or go back.</Hint>
            ) : (
              <>
                {worst === 'caution' ? (
                  <Check
                    label={prepared.intent.pastLimit ? 'I want to see the wallet\'s contract refuse this payment.' : 'I have read the cautions and checked the address.'}
                    checked={read} onChange={setRead} disabled={busy}
                  />
                ) : null}
                {state.phase === 'ready' ? (
                  <Button label="Confirm with passkey" kind="primary" disabled={worst === 'caution' && !read} onPress={onConfirm} />
                ) : null}
              </>
            )}
            {state.phase === 'signing' ? <Progress>Waiting for your device.</Progress> : null}
            {state.phase === 'submitting' ? <Progress>Signed. Sending to the network. This takes a few seconds. Keep this page open.</Progress> : null}
            <Button label="Change the payment" kind={prepared.blocked ? 'primary' : 'secondary'} disabled={busy} onPress={change} />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
