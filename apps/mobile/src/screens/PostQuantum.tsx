// The post-quantum key: a second key of this browser that signs together with the passkey.
// This is the list view. Adding the key and removing its rule are changes to the wallet's own
// rules, so the review, the confirmation and the second look afterwards are the Security
// screen's, which shows this view in place of its own list.
import { useCallback, useEffect, useRef, useState } from 'react';
import { TESTNET, explainError } from '@jayx/core';
import type { ExplainedError, PairRule, RuleSigner, Wallet } from '@jayx/core';
import { forgetPostQuantumKey, makePostQuantumKey, postQuantumOf, setUsesPostQuantum, usesPostQuantum } from '../wallet';
import type { PostQuantumState } from '../wallet';
import { Body, Button, Card, Choice, ErrorNotice, Heading, Hint, Notice, Progress, Row, Screen, Title } from '../ui';

const config = TESTNET.postQuantum;
const ALGORITHM = config ? config.algorithm : 'ML-DSA';

type Use = 'both' | 'passkey';

/** What a rule that is not this browser's own is, in one sentence. */
function otherRuleWords(item: PairRule): string {
  if (item.mine) return 'This passkey with a post-quantum key that is not in this browser. Nothing can be signed under it from here.';
  return 'Another passkey with a post-quantum key of its own.';
}

export function PostQuantum({ wallet, canChange, onAdd, onRemove, onClose }: {
  wallet: Wallet;
  /** False while the wallet's rules are still being read or a change cannot be started. */
  canChange: boolean;
  /** The key is made and kept. It goes to the review, which the passkey confirms. */
  onAdd: (key: RuleSigner) => void;
  /** One rule goes, through its own review. */
  onRemove: (ruleId: number) => void;
  onClose: () => void;
}) {
  const [found, setFound] = useState<PostQuantumState | null>(null);
  const [error, setError] = useState<ExplainedError | null>(null);
  const [reading, setReading] = useState(true);
  const [making, setMaking] = useState(false);
  const [use, setUse] = useState<Use>(usesPostQuantum(wallet.address) ? 'both' : 'passkey');
  // Only the latest reading counts.
  const request = useRef(0);

  const read = useCallback(() => {
    const mine = ++request.current;
    setReading(true);
    setError(null);
    postQuantumOf(wallet.address).then(
      (state) => { if (request.current === mine) { setFound(state); setReading(false); } },
      (problem) => { if (request.current === mine) { setError(explainError(problem)); setReading(false); } },
    );
  }, [wallet.address]);
  useEffect(() => { read(); return () => { request.current++; }; }, [read]);

  function add() {
    setMaking(true);
    setError(null);
    // Making the key opens no device prompt. It is written to this browser before the review starts.
    makePostQuantumKey(wallet.address).then(
      (key) => { setMaking(false); onAdd(key); },
      (problem) => { setMaking(false); setError(explainError(problem)); },
    );
  }

  function forget() {
    setError(null);
    forgetPostQuantumKey(wallet.address).then(read, (problem) => setError(explainError(problem)));
  }

  function choose(value: Use) {
    setUse(value);
    setUsesPostQuantum(wallet.address, value === 'both');
  }

  const ready = found ? found.ready : null;
  const others = found ? found.rules.filter((item) => item !== ready) : [];
  const off = !canChange || reading || making;

  return (
    <Screen foot={<Button label="Back to the wallet" kind="quiet" onPress={onClose} />}>
      <Title>Post-quantum key</Title>
      <Card>
        <Heading>What this is</Heading>
        <Body>
          A second key for this wallet, of a kind that a future quantum computer is not expected to break ({ALGORITHM}). This browser makes it and keeps it, and it signs together with your passkey.
        </Body>
        <Hint>
          Your passkey keeps working by itself, so this does not yet protect the wallet from a quantum computer. It puts the key and its rule in place, and the network checks both signatures on the payments that carry them.
        </Hint>
      </Card>

      <Card>
        <Heading>On this browser</Heading>
        {error ? <ErrorNotice error={error} /> : null}
        {reading && !found ? <Progress>Reading this browser's key and the wallet's rules from the test network.</Progress> : null}

        {found && found.problem === 'not-offered' ? <Notice tone="caution">This build offers no post-quantum key.</Notice> : null}
        {found && found.problem === 'no-ml-dsa' ? (
          <Notice tone="caution">This browser cannot make a post-quantum key yet. Nothing else in the wallet changes. A newer browser may offer it.</Notice>
        ) : null}
        {found && found.problem === 'no-storage' ? (
          <Notice tone="caution">This browser does not let the site keep a key, as in a private window. Nothing else in the wallet changes.</Notice>
        ) : null}
        {found && found.problem === 'no-passkey' ? (
          <Notice tone="caution">The passkey that is signed in could not be told. Sign out and in again.</Notice>
        ) : null}
        {found && found.reason ? <Row label="REASON">{found.reason}</Row> : null}
        {found && found.reason && found.browser ? <Row label="THIS BROWSER">{found.browser}</Row> : null}

        {found && !found.problem && ready ? (
          <>
            <Row label="STATUS">In place. Rule {ready.rule.id} of this wallet needs this passkey and this browser's key together.</Row>
            <Choice
              label="Payments from this browser are signed by" value={use} onChange={choose}
              options={[
                { value: 'both', label: 'Both keys', note: 'Passkey and post-quantum key' },
                { value: 'passkey', label: 'Passkey alone', note: 'As before' },
              ]}
            />
            <Hint>
              You are asked for the passkey as always. The second signature is added by this browser without a second question. A token with a spending limit is paid by the passkey alone, so that the limit keeps counting. Changes to the wallet and requests from sites are also signed by the passkey alone.
            </Hint>
            <Button label="Remove the post-quantum key" disabled={off} onPress={() => onRemove(ready.rule.id)} />
          </>
        ) : null}

        {found && !found.problem && !ready && found.held ? (
          <>
            <Row label="STATUS">This browser holds a key, but no rule of the wallet names it together with this passkey. Payments are signed by the passkey alone.</Row>
            <Button label="Add it to the wallet" kind="primary" disabled={off} busy={making} onPress={add} />
            <Button label="Drop the key from this browser" disabled={off} onPress={forget} />
          </>
        ) : null}

        {found && !found.problem && !ready && !found.held ? (
          <>
            <Row label="STATUS">Not set up. Payments are signed by the passkey alone.</Row>
            <Button label="Add a post-quantum key" kind="primary" disabled={off} busy={making} onPress={add} />
            {making ? <Progress spinner={false}>Making the key in this browser.</Progress> : null}
          </>
        ) : null}

        {found && !found.problem ? (
          <Hint>
            The key lives in this browser only. Clearing this site's data removes it, and it cannot be moved to another device. The wallet never depends on it: the passkey opens the wallet without it, and the rule can be removed at any time.
          </Hint>
        ) : null}
      </Card>

      {others.length > 0 ? (
        <Card>
          <Heading>Other post-quantum rules</Heading>
          <Body>Rules of this wallet that need a passkey and a post-quantum key which is not this browser's. They are read from the network.</Body>
          {others.map((item) => (
            <Row key={item.rule.id} label={`RULE ${item.rule.id}`}>{otherRuleWords(item)}</Row>
          ))}
          {others.map((item) => (
            <Button key={item.rule.id} label={`Remove rule ${item.rule.id}`} disabled={off} onPress={() => onRemove(item.rule.id)} />
          ))}
        </Card>
      ) : null}

      <Button label="Read again" kind="quiet" disabled={reading} busy={reading && found !== null} onPress={read} />
    </Screen>
  );
}
