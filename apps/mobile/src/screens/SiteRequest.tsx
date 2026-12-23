// A site asks the wallet. This screen fills a window that a site opened for one request.
//
// The site is named by its address as the browser reports it. A contract call it asks for is
// previewed by the network and reviewed here by the same rules as a pasted one: a call that a
// rule blocks is never signed, and the device is not asked. The site gets one answer. When the
// answer is no, it is not told why.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Linking } from 'react-native';
import { SITE_CODES, TESTNET, checkAsked, explorerLink, inGroups, truncateMiddle, worstLevel } from '@jayx/core';
import type { OutsideCalls, OutsideCallsState, Site, Wallet } from '@jayx/core';
import type { DecidedRequest, SiteWindow, SiteWindowState } from '../adapters/siteWindow';
import { SIGNATURE_LEDGERS } from '../adapters/transfers';
import { outsideCallsOf, readPasted } from '../wallet';
import { listedTokens } from '../tokenList';
import { useBackLock } from '../back';
import { CallCard, WhatItDoes } from '../CallReview';
import { Body, Button, Card, Check, ErrorNotice, Heading, Hint, Mono, Notice, Progress, RiskNote, Row, Screen, Title } from '../ui';

const IDLE: OutsideCallsState = {
  phase: 'idle', prepared: null, result: null, error: null, refreshed: false, verifying: false, finding: null, verifyError: null,
};

type Asked = Extract<SiteWindowState, { status: 'asked' }>;
type Answered = Extract<SiteWindowState, { status: 'answered' }>;

/** Who is asking, as the browser reported it, with what the wallet can and cannot say about it. */
function WhoAsks({ site }: { site: Site }) {
  return (
    <>
      <Row label="ASKED BY">{site.origin}</Row>
      {site.local ? <Hint>A page on this computer.</Hint> : null}
      {site.encoded ? <Hint>This name is written in an encoded form. Names like that can be made to look like another site's name.</Hint> : null}
      <Hint>The wallet knows the address of the site and nothing else about it. Check that it is the site you came from.</Hint>
    </>
  );
}

/** The last thing this window shows. The window closes by itself where the browser allows it. */
function Closing({ title, children, ask, wait = false }: { title: string; children?: ReactNode; ask: SiteWindow; wait?: boolean }) {
  // An answer that needs no reading closes the window at once. One with something to read waits for a press.
  useEffect(() => {
    if (wait) return;
    const timer = setTimeout(() => ask.close(), 1200);
    return () => clearTimeout(timer);
  }, [ask, wait]);
  return (
    <Screen>
      <Title>{title}</Title>
      {children}
      <Card>
        <Button label="Close this window" kind="primary" onPress={() => ask.close()} />
        <Hint>If the window stays open, close it yourself and go back to the site.</Hint>
      </Card>
    </Screen>
  );
}

function AddressRequest({ ask, asked, answered, wallet }: { ask: SiteWindow; asked: Asked; answered: Answered | null; wallet: Wallet }) {
  if (answered) {
    return answered.told === 'done'
      ? <Closing ask={ask} title="Shared"><Body>The site was told the address of this wallet.</Body></Closing>
      : <Closing ask={ask} title="Refused"><Body>The site was told no. It did not learn the address.</Body></Closing>;
  }
  return (
    <Screen>
      <Title>A site asks for your address</Title>
      <Card>
        <WhoAsks site={asked.site} />
      </Card>
      <Card>
        <Heading>What it would learn</Heading>
        <Body>The address of this wallet. With it, anyone can look up what the wallet holds and what it has done on the public network. An address alone cannot move anything.</Body>
        <Row label="YOUR ADDRESS">{truncateMiddle(wallet.address, 6, 6)}</Row>
        <Mono>{inGroups(wallet.address).join(' ')}</Mono>
        <Hint>The wallet does not remember this site. It asks again every time.</Hint>
        <Button label="Share the address" kind="primary" onPress={() => ask.answer({ address: wallet.address })} />
        <Button label="Refuse" kind="quiet" onPress={() => ask.refuse()} />
      </Card>
    </Screen>
  );
}

/** How long a signed approval stays usable, in minutes. A ledger closes about every five seconds. */
const APPROVAL_MINUTES = Math.ceil((SIGNATURE_LEDGERS * 5) / 60);

/** A name for the request, when the site gave none. It only has to tell requests apart. */
const newRequestId = (): string => `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function OperationsRequest({ ask, asked, answered, wallet }: {
  ask: SiteWindow; asked: Asked & { request: Extract<DecidedRequest, { method: 'submitOperations' }> }; answered: Answered | null; wallet: Wallet;
}) {
  const request = asked.request;
  const requestId = useMemo(() => request.requestId ?? newRequestId(), [request]);
  // Whether the wallet takes the operation at all, decided on this device before the network is asked.
  const taken = useMemo(
    () => checkAsked(readPasted(request.operation), { wallet: wallet.address, tokens: listedTokens(wallet.address), address: request.address }),
    [request, wallet.address],
  );

  const [calls, setCalls] = useState<OutsideCalls | null>(null);
  useEffect(() => {
    if (!taken.ok) {
      // A no that depends on which wallet is open is sent only when the person closes the request.
      if (taken.code !== SITE_CODES.refused) ask.fail(taken.code, taken.message);
      return;
    }
    const made = outsideCallsOf(wallet.address);
    setCalls(made);
    void made.prepare({ data: request.operation, askedBy: asked.site.origin });
    return () => { made.dispose(); setCalls(null); };
    // One request per window: this runs once for it.
  }, [ask, taken, request, wallet.address, asked.site.origin]);
  const subscribe = useCallback((listener: () => void) => (calls ? calls.subscribe(listener) : () => {}), [calls]);
  const getState = useCallback(() => (calls ? calls.getState() : IDLE), [calls]);
  const state = useSyncExternalStore(subscribe, getState, getState);

  const [read, setRead] = useState(false);
  // A refusal also drops whatever was being prepared, so that nothing of it is left waiting for a signature.
  const refuse = () => { calls?.reset(); ask.refuse(); };
  const prepared = state.prepared;
  const busy = state.phase === 'signing' || state.phase === 'submitting';
  useBackLock(busy || state.phase === 'preparing');
  const worst = prepared ? worstLevel(prepared.risks) : null;

  // Whether the signed call was ever handed over for sending. Noted the moment it happens, not when the screen next draws.
  const handedOver = useRef(false);
  useEffect(() => {
    if (!calls) return;
    return calls.subscribe(() => { if (calls.getState().phase === 'submitting') handedOver.current = true; });
  }, [calls]);

  // The one answer. Two rules decide it.
  // Before the person has confirmed, nothing about this wallet is answered by itself: a call that
  // cannot be prepared waits for the person to close it, and the site hears a plain no. Otherwise
  // a site could learn things about the wallet, such as whether a guessed address is its own,
  // from how a request fails.
  // After the person has confirmed, the outcome is told the moment it is known. An error answer
  // always means that nothing was sent, so when that is not certain the answer is "not known yet".
  //
  // "Failed" is never answered from here. The passkey signs the call, not the transaction. When
  // the network turns the transaction down, the signed approval is still good until it runs out,
  // and it is public by then, so anyone may send it again. A site that hears "failed" would ask
  // again, and the call could then happen twice. This window answers once and closes, so it
  // cannot wait for the approval to run out: the honest answer is "not known yet".
  const [told, setTold] = useState<'success' | 'turned-down' | 'pending' | 'not-sent' | 'stopped' | null>(null);
  useEffect(() => {
    if (told !== null) return;
    if (state.phase === 'done' && state.result) {
      setTold('success');
      ask.answer({ requestId, status: 'success', txHash: state.result.hash });
    } else if (state.phase === 'failed' && state.error) {
      const kind = state.error.kind;
      const aboutTheCall = kind === 'would-fail' || kind === 'not-a-transaction' || kind === 'over-limit' || kind === 'not-enough-funds';
      if (!handedOver.current) {
        setTold('stopped');
      } else if (kind === 'failed-on-network') {
        setTold('turned-down');
        ask.answer({ requestId, status: 'pending' });
      } else if (!aboutTheCall && kind !== 'sponsor-refused') {
        setTold('pending');
        ask.answer({ requestId, status: 'pending' });
      } else {
        setTold('not-sent');
        if (aboutTheCall) ask.fail(SITE_CODES.invalid, 'The network turned the call down before it was sent. Nothing was sent.');
        else ask.fail(SITE_CODES.service, 'The wallet could not send it. Nothing was sent.');
      }
    }
  }, [ask, requestId, told, state.phase, state.result, state.error]);

  if (!taken.ok && taken.code === SITE_CODES.refused) {
    if (answered) return <Closing ask={ask} title="Refused"><Body>The site was told no. It was not told why. Nothing was signed and nothing was sent.</Body></Closing>;
    return (
      <Screen>
        <Title>Not something the wallet does for a site</Title>
        <Card>
          <WhoAsks site={asked.site} />
          <Body>{taken.message}</Body>
          <Hint>Nothing was signed and your device was not asked. The site is told no, and not why.</Hint>
          <Button label="Refuse and close" kind="primary" onPress={() => ask.refuse()} />
        </Card>
      </Screen>
    );
  }

  if (!taken.ok) {
    return (
      <Closing ask={ask} title="Not taken" wait>
        <Card>
          <WhoAsks site={asked.site} />
          <Body>{taken.message}</Body>
          <Hint>The site was told that the wallet does not take this request. Nothing was signed and nothing was sent.</Hint>
        </Card>
      </Closing>
    );
  }

  if (state.phase === 'done' && state.result && prepared) {
    const hash = state.result.hash;
    return (
      <Closing ask={ask} title="Done" wait>
        <Body>The call was signed by your passkey and confirmed on the test network in ledger {state.result.ledger}. The site was told.</Body>
        <Card>
          <Row label="ASKED BY">{asked.site.origin}</Row>
          <WhatItDoes review={prepared} wallet={wallet.address} />
          <Row label="NETWORK FEE">Free for you</Row>
          <Button label="View on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'tx', hash))} />
        </Card>
      </Closing>
    );
  }

  if (state.phase === 'failed' && told === 'stopped') {
    if (answered) return <Closing ask={ask} title="Refused"><Body>The site was told no. It was not told why. Nothing was signed and nothing was sent.</Body></Closing>;
    return (
      <Screen>
        <Title>Could not be prepared</Title>
        {state.error ? <ErrorNotice error={state.error} /> : null}
        <Card>
          <WhoAsks site={asked.site} />
          <Hint>Nothing was signed and your device was not asked. The site is told no, and not why. To try again, start from the site.</Hint>
          <Button label="Refuse and close" kind="primary" onPress={() => ask.refuse()} />
        </Card>
      </Screen>
    );
  }

  if (state.phase === 'failed') {
    const unsure = told === 'pending';
    const turnedDown = told === 'turned-down';
    return (
      <Closing ask={ask} title={unsure ? 'Not known yet' : turnedDown ? 'Turned down by the network' : 'Not sent'} wait>
        {/* The usual notice for this error says "you can try again", which is wrong here for a few minutes. */}
        {state.error && !turnedDown ? <ErrorNotice error={state.error} /> : null}
        <Card>
          <Row label="ASKED BY">{asked.site.origin}</Row>
          <Hint>
            {unsure
              ? 'The site was told that the outcome is not known yet. Look at the wallet\'s latest activity before you ask again.'
              : turnedDown
                ? `The call was sent and the network turned it down. Nothing changed in the wallet. The approval you signed stays usable for about ${APPROVAL_MINUTES} more minutes, so the site was told that the outcome is not known yet. Do not approve the same request again before then.`
                : 'The site was told that the request was not carried out and that nothing was sent. To try again, start from the site.'}
          </Hint>
          {unsure || turnedDown ? <Button label="View the wallet on the explorer" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', wallet.address))} /> : null}
        </Card>
      </Closing>
    );
  }

  if (answered) {
    // Refused here, by the person.
    return <Closing ask={ask} title="Refused"><Body>The site was told no. It was not told why. Nothing was signed and nothing was sent.</Body></Closing>;
  }

  return (
    <Screen>
      <Title>A site asks you to approve a call</Title>
      <Hint>Read what it does. Confirm only if you asked the site for exactly this.</Hint>
      <Card>
        <WhoAsks site={asked.site} />
      </Card>

      {state.phase === 'preparing' || state.phase === 'idle' ? (
        <Card>
          {state.error ? <ErrorNotice error={state.error} /> : null}
          <Progress>
            {state.error ? 'Getting the call ready again. This takes a few seconds.' : 'Asking the network what this call would do. This takes a few seconds.'}
          </Progress>
          <Button label="Refuse" kind="quiet" onPress={refuse} />
        </Card>
      ) : null}

      {prepared && (state.phase === 'ready' || busy) ? (
        <>
          <CallCard review={prepared} wallet={wallet.address} source="site" />

          {prepared.risks.map((risk) => <RiskNote key={risk.code} risk={risk} />)}

          <Card>
            {/* Messages about the last attempt sit next to the button, where the person is looking. */}
            {state.error ? <ErrorNotice error={state.error} /> : null}
            {state.refreshed ? <Notice>The review was out of date and has been prepared again. Check it and confirm once more.</Notice> : null}
            {prepared.blocked ? (
              <Hint>This call cannot be confirmed. Nothing was signed and your device was not asked. The site is told no, and not why.</Hint>
            ) : (
              <>
                {worst === 'caution' ? <Check label="I have read the cautions and I asked the site for this." checked={read} onChange={setRead} disabled={busy} /> : null}
                {state.phase === 'ready' ? (
                  // Nothing may run between the press and confirm(): it opens the device prompt.
                  <Button label="Confirm with passkey" kind="primary" disabled={worst === 'caution' && !read} onPress={() => void calls?.confirm()} />
                ) : null}
              </>
            )}
            {state.phase === 'signing' ? <Progress>Waiting for your device.</Progress> : null}
            {state.phase === 'submitting' ? <Progress>Signed. Sending to the network. This takes a few seconds. Keep this window open.</Progress> : null}
            <Button label={prepared.blocked ? 'Refuse and close' : 'Refuse'} kind={prepared.blocked ? 'primary' : 'quiet'} disabled={busy} onPress={refuse} />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

/**
 * Everything a window opened by a site shows. `signIn` is the screen for a browser where no
 * wallet is open yet: the request waits behind it.
 */
export function SiteRequest({ ask, wallet, signIn }: {
  ask: SiteWindow; wallet: Wallet | null;
  signIn: (asking: { site: string; onRefuse: () => void }) => ReactNode;
}) {
  const now = useSyncExternalStore(ask.subscribe, ask.getState, ask.getState);
  // The request is kept after it was answered, so that the last screen can still say what it was.
  const asked = useRef<Asked | null>(null);
  if (now.status === 'asked') asked.current = now;
  const open = asked.current;
  const answered = now.status === 'answered' ? now : null;

  if (now.status === 'waiting') {
    return (
      <Screen>
        <Title>Opened by a site</Title>
        <Progress>Waiting for the site to say what it asks for.</Progress>
      </Screen>
    );
  }
  if (now.status === 'lost') {
    return (
      <Closing ask={ask} title="Nothing to answer" wait>
        <Body>{now.message}</Body>
        <Hint>Nothing was shared, signed or sent. To use the wallet by itself, open its address in a tab of its own.</Hint>
      </Closing>
    );
  }
  if (open && wallet) {
    const request = open.request;
    if (request.method === 'getAddress') return <AddressRequest ask={ask} asked={open} answered={answered} wallet={wallet} />;
    return <OperationsRequest ask={ask} asked={{ ...open, request }} answered={answered} wallet={wallet} />;
  }
  if (now.status === 'asked') return <>{signIn({ site: now.site.origin, onRefuse: () => ask.refuse() })}</>;

  // Answered without a decision: a question the wallet answers by itself, or a request it does not take.
  const done = now.told === 'done';
  return (
    <Closing ask={ask} title={done ? 'Answered' : now.told === 'refused' ? 'Refused' : 'Not taken'} wait={!done && now.told !== 'refused'}>
      <Card>
        <Row label="ASKED BY">{now.site.origin}</Row>
        <Body>{now.told === 'refused' ? 'The site was told no. Nothing was shared, signed or sent.' : now.message}</Body>
        {now.told === 'not-taken' ? <Hint>The site was told that the wallet does not take this request. Nothing was signed and nothing was sent.</Hint> : null}
      </Card>
    </Closing>
  );
}
