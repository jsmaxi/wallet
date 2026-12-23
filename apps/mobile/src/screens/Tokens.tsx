// Tokens: the person's own list. What the wallet is built with, what they added, what is hidden,
// and where more can be found: a published list, an address typed by hand, or something that
// arrived in the wallet unasked. Nothing here signs or pays. A token joins the list only after the
// network itself has said what it is, and the list stays on this browser.
import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import {
  ADDED_TOKENS_MAX, TESTNET, explorerLink, formatUnits, inGroups, readTokenAsk, searchTokenList, tokenOrigin, truncateMiddle,
} from '@jayx/core';
import type { ListEntry, TokenCandidate, TokenCheck, TokenInfo, TokenList, Wallet } from '@jayx/core';
import { usePrefs } from '../prefs';
import { colors, figures, fonts, sizes, space, weights } from '../theme';
import { candidateFromAsk, candidateFromEntry, fetchTokenList, lookAtToken, tokensOf, useTokens } from '../tokenList';
import { TokenIcon, tokenArtFor } from '../TokenIcon';
import { useActivity } from '../useActivity';
import { useBalances } from '../useBalances';
import { HIDDEN_AMOUNT } from '../WalletSheet';
import { Button, Card, Check, Field, Heading, Hint, Mono, Notice, Problem, Progress, Row, Screen, TextButton, Title } from '../ui';

// A long list is put on the page this many entries at a time.
const ENTRIES_AT_A_TIME = 10;

type Passed = Extract<TokenCheck, { ok: true }>;
/** What stands on the review: the token as the network describes it, and what a list said about it. */
type Review = { check: Passed; candidate: TokenCandidate; site: string | null };

const kindWords = (token: TokenInfo): string => (token.added?.kind === 'contract' ? 'Custom contract' : 'Classic asset');
// Where an added token was found: typed in, noticed among what arrived in the wallet, or on a list, which is then named.
const TYPED = 'typed';
const ARRIVED = 'arrived';
const foundWords = (source: string): string => (source === TYPED ? 'typed in' : source === ARRIVED ? 'found among what arrived in this wallet' : `from the list "${source}"`);

export function Tokens({ wallet, onClose }: { wallet: Wallet; onClose: () => void }) {
  const store = tokensOf(wallet.address);
  const tokens = useTokens(wallet.address);
  const { funds } = useBalances(wallet.address);
  const { state: recent } = useActivity(wallet.address);
  const { hidden: amountsHidden } = usePrefs();

  const [review, setReview] = useState<Review | null>(null);
  const [read, setRead] = useState(false);
  // Which token is being checked against the network right now: its contract, or what was typed.
  const [looking, setLooking] = useState<string | null>(null);
  // What the last check said no to, shown beside the control that asked.
  const [refused, setRefused] = useState<{ at: string; message: string } | null>(null);
  const [said, setSaid] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);

  const source = TESTNET.tokenLists[0] ?? null;
  const [list, setList] = useState<TokenList | null>(null);
  const [listState, setListState] = useState<'closed' | 'reading' | 'failed'>('closed');
  const [listProblem, setListProblem] = useState('');
  const [search, setSearch] = useState('');
  const [entriesShown, setEntriesShown] = useState(ENTRIES_AT_A_TIME);
  const [typed, setTyped] = useState('');

  // An answer that comes after the screen was left is dropped.
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const full = tokens.added.length >= ADDED_TOKENS_MAX;
  const balanceOf = (token: TokenInfo): string => {
    if (funds.unread.includes(token.contract)) return 'could not be read';
    const item = funds.items.find((entry) => entry.token.contract === token.contract);
    if (!item) return funds.error ? 'not read' : 'reading';
    return amountsHidden ? HIDDEN_AMOUNT : formatUnits(item.units, token.decimals, { minFraction: 2 });
  };

  async function openList() {
    if (!source) return;
    setListState('reading');
    setListProblem('');
    try {
      const fetched = await fetchTokenList(source);
      if (!alive.current) return;
      setList(fetched);
      setListState('closed');
    } catch (error) {
      if (!alive.current) return;
      setListProblem(String((error as { message?: unknown } | null)?.message ?? 'The list could not be fetched.'));
      setListState('failed');
    }
  }

  /** Asks the network what a candidate is. A yes opens the review, a no is said where it was asked. */
  async function look(candidate: TokenCandidate, at: string, site: string | null) {
    if (looking !== null) return;
    setLooking(at);
    setRefused(null);
    setSaid('');
    try {
      const check = await lookAtToken(wallet.address, candidate);
      if (!alive.current) return;
      if (check.ok) { setRead(false); setReview({ check, candidate, site }); }
      else setRefused({ at, message: check.message });
    } catch {
      if (alive.current) setRefused({ at, message: 'The network did not answer, so the token could not be checked. Try again.' });
    } finally {
      if (alive.current) setLooking(null);
    }
  }

  function lookAtTyped() {
    const asked = readTokenAsk(typed);
    if (!asked.ok) {
      // A secret key must never stay on the screen: the field is emptied at once.
      if (asked.problem === 'secret-key') setTyped('');
      setRefused({ at: 'typed', message: asked.problem === 'secret-key' ? `${asked.message} The field was emptied.` : asked.message });
      return;
    }
    const candidate = candidateFromAsk(asked.ask);
    if (!candidate) { setRefused({ at: 'typed', message: 'This code and issuer do not name an asset.' }); return; }
    void look(candidate, 'typed', null);
  }

  function add() {
    if (!review) return;
    const token = review.check.token;
    const result = store.add(token);
    setReview(null);
    if (result.ok) {
      setTyped('');
      setSaid(`${token.symbol} was added. It now shows in your balances.`);
    } else {
      setRefused({ at: 'list', message: result.message });
    }
  }

  function remove(token: TokenInfo) {
    store.remove(token.contract);
    setRemoving(null);
    setSaid(`${token.symbol} was removed from your list. Whatever the wallet holds of it is still in the wallet.`);
  }

  // ----- The review: what the network says, before anything joins the list -----
  if (review) {
    const { token, cautions } = review.check;
    const custom = token.added?.kind === 'contract';
    return (
      <Screen foot={<Button label="Not now" kind="quiet" onPress={() => setReview(null)} />}>
        <Title>Add {token.symbol}?</Title>
        <Hint>Read from the network just now. Adding it changes nothing there: it makes this browser show the token.</Hint>
        <Card>
          <Row label="TOKEN">{token.symbol}</Row>
          <Row label="KIND">{custom ? 'Custom contract: someone\'s own code that answers like a token' : 'Classic asset, through the network\'s built-in asset contract'}</Row>
          {token.issuer ? (
            <>
              <Text style={styles.rowLabel}>ISSUER</Text>
              <Mono>{inGroups(token.issuer).join(' ')}</Mono>
            </>
          ) : null}
          <Text style={styles.rowLabel}>CONTRACT</Text>
          <Mono>{inGroups(token.contract).join(' ')}</Mono>
          <Row label="COUNTS WITH">{`${token.decimals} decimals`}</Row>
          {custom ? <Row label="CALLS ITSELF">{token.name}</Row> : null}
          <Row label="FOUND">{token.added?.source === TYPED ? 'Typed by you' : token.added?.source === ARRIVED ? 'Among what arrived in this wallet' : `On the list "${token.added?.source ?? ''}"`}</Row>
          {review.candidate.name !== null && review.candidate.name !== token.symbol && !custom ? <Row label="THE LIST CALLS IT">{review.candidate.name}</Row> : null}
          {review.site !== null ? <Row label="THE LIST NAMES THE SITE">{review.site}</Row> : null}
          <TextButton label="Open it on the explorer" icon="external" onPress={() => void Linking.openURL(explorerLink(TESTNET, 'contract', token.contract))} />
        </Card>
        {cautions.map((caution) => (
          <Notice key={caution.code} tone="caution"><Text style={styles.strong}>{caution.title}</Text> {caution.detail}</Notice>
        ))}
        <Card>
          <Hint>
            The wallet checked that this address holds {custom ? 'a contract that answers like a token' : 'the asset contract of this code and issuer'}, and nothing more.
            It cannot tell who stands behind a token or what it is worth. The token gets no price here{custom ? ', no spending limit' : ''} and the plain coin.
          </Hint>
          {cautions.length > 0 ? <Check label="I have read this and want it on my list" checked={read} onChange={setRead} /> : null}
          <Button label={`Add ${token.symbol} to my list`} kind="primary" disabled={cautions.length > 0 && !read} onPress={add} />
        </Card>
      </Screen>
    );
  }

  // ----- The list -----
  const found = list ? searchTokenList(list.entries, search) : [];
  const strangers = recent.unlisted.filter((sender) => !tokens.ignored.includes(sender.contract));
  const entryWords = (entry: ListEntry): string => (entry.issuer !== null
    ? `Classic asset of ${truncateMiddle(entry.issuer)}`
    : `A contract, ${truncateMiddle(entry.contract)}`);

  return (
    <Screen foot={<Button label="Back to the wallet" kind="quiet" onPress={onClose} />}>
      <Title>Tokens</Title>
      <Hint>What this wallet shows. The list is yours and is kept on this browser only. What the wallet holds is on the network either way.</Hint>

      <Card>
        <Heading>Your list</Heading>
        {/* All at once. The network's own token always shows, so it is not counted here. */}
        {tokens.all.some((token) => !token.native) ? (
          <View style={styles.links}>
            {tokens.all.some((token) => !token.native && !tokens.hidden.includes(token.contract))
              ? <TextButton label="Hide all" icon="eye-off" onPress={() => { store.setAllHidden(true); setSaid(''); }} /> : null}
            {tokens.hidden.length > 0
              ? <TextButton label="Show all" icon="eye" onPress={() => { store.setAllHidden(false); setSaid(''); }} /> : null}
          </View>
        ) : null}
        {tokens.all.map((token, index) => {
          const origin = tokenOrigin(token, tokens.all);
          const isHidden = tokens.hidden.includes(token.contract);
          return (
            <View key={token.contract} style={[styles.token, index > 0 && styles.next]}>
              <View style={styles.line}>
                <View style={styles.coin}><TokenIcon art={tokenArtFor(token)} size={28} /></View>
                <View style={styles.names}>
                  <Text style={styles.symbol}>{token.symbol}{isHidden ? <Text style={styles.tag}>  HIDDEN</Text> : null}</Text>
                  {origin !== null ? <Text style={styles.origin}>{origin}</Text> : null}
                </View>
                <Text style={styles.amount} numberOfLines={1}>{balanceOf(token)}</Text>
              </View>
              <Hint>
                {token.added
                  ? `Added by you. ${kindWords(token)}, ${foundWords(token.added.source)}.`
                  : token.native ? 'The network\'s own token. Always shown.' : `Part of the wallet. ${token.issuer ? 'Classic asset' : 'Custom contract'}.`}
              </Hint>
              {removing === token.contract ? (
                <View style={styles.links}>
                  <TextButton label={`Yes, remove ${token.symbol}`} onPress={() => remove(token)} />
                  <TextButton label="Keep" onPress={() => setRemoving(null)} />
                </View>
              ) : token.native ? null : (
                <View style={styles.links}>
                  <TextButton
                    label={isHidden ? 'Show' : 'Hide'} icon={isHidden ? 'eye' : 'eye-off'}
                    onPress={() => { store.setHidden(token.contract, !isHidden); setSaid(''); }}
                  />
                  {token.added ? <TextButton label="Remove" icon="close" onPress={() => setRemoving(token.contract)} /> : null}
                </View>
              )}
            </View>
          );
        })}
        {said ? <Notice onDismiss={() => setSaid('')}>{said}</Notice> : null}
        {refused?.at === 'list' ? <Problem>{refused.message}</Problem> : null}
        <Hint>
          A hidden token leaves the balances, the choice in Send and the sum of what the wallet is worth. It stays here with its balance, and nothing about it changes on the network.
          A classic asset is an issuer's asset that the network itself keeps. A custom contract is a token that is a program of its own.
        </Hint>
      </Card>

      {source ? (
        <Card>
          <Heading>Add from a list</Heading>
          <Hint>
            A list is someone's own collection, here the one of {source.provider}. Being on it says nothing about a token: the same code can be on it from several issuers. The wallet asks the network what each one is before it is added.
          </Hint>
          {list === null ? (
            <>
              <Button label={`Fetch the list of ${source.provider}`} busy={listState === 'reading'} disabled={full} onPress={() => void openList()} />
              {listState === 'reading' ? <Progress spinner={false}>Fetching the list. Nothing about this wallet is sent with the request.</Progress> : null}
              {listState === 'failed' ? <Problem>{listProblem} Adding by address below still works.</Problem> : null}
            </>
          ) : (
            <>
              <Hint>
                "{list.name}", by {list.provider}: {list.entries.length} tokens{list.leftOut > 0 ? `, and ${list.leftOut} more that this wallet cannot use` : ''}.
              </Hint>
              <Field label="Search by code, name, issuer or contract" value={search} onChangeText={(text) => { setSearch(text); setEntriesShown(ENTRIES_AT_A_TIME); }} placeholder="USDC" exact />
              {found.length === 0 ? <Hint>Nothing on the list matches.</Hint> : null}
              {found.slice(0, entriesShown).map((entry, index) => {
                const listed = tokens.all.some((token) => token.contract === entry.contract);
                return (
                  <View key={entry.contract} style={[styles.token, index > 0 && styles.next]}>
                    <View style={styles.line}>
                      <View style={styles.names}>
                        <Text style={styles.symbol}>{entry.code ?? 'No code given'}</Text>
                        <Text style={styles.origin}>{entryWords(entry)}</Text>
                      </View>
                      {listed
                        ? <Text style={styles.onList}>On your list</Text>
                        : <TextButton label={looking === entry.contract ? 'Checking' : 'Look at it'} disabled={looking !== null || full} onPress={() => void look(candidateFromEntry(entry, list.name), entry.contract, entry.site)} />}
                    </View>
                    {/* A list that has no name for a contract repeats its address: that says nothing new. */}
                    {entry.name !== null && entry.name !== entry.code && !entry.contract.startsWith(entry.name) ? <Hint>The list calls it {entry.name}{entry.site !== null ? `, of ${entry.site}` : ''}.</Hint> : null}
                    {refused?.at === entry.contract ? <Problem>{refused.message}</Problem> : null}
                  </View>
                );
              })}
              {found.length > entriesShown ? <TextButton label={`Show more (${found.length - entriesShown} left)`} onPress={() => setEntriesShown(entriesShown + ENTRIES_AT_A_TIME)} /> : null}
            </>
          )}
        </Card>
      ) : null}

      <Card>
        <Heading>Add by address</Heading>
        <Hint>A token's contract address (C…), or a classic asset as CODE:ISSUER. Take it from whoever issues the token, not from a message.</Hint>
        <Field label="Contract address, or CODE:ISSUER" value={typed} onChangeText={(text) => { setTyped(text); setRefused(null); }} placeholder="C… or USDC:G…" tall exact disabled={full} />
        {refused?.at === 'typed' ? <Problem>{refused.message}</Problem> : null}
        <Button label="Look at it" busy={looking === 'typed'} disabled={full || typed.trim() === '' || (looking !== null && looking !== 'typed')} onPress={lookAtTyped} />
        {full ? <Hint>A list holds at most {ADDED_TOKENS_MAX} added tokens. Remove one first.</Hint> : null}
      </Card>

      <Card>
        <Heading>Found in this wallet</Heading>
        <Hint>
          Anyone can send any token to any address. What arrives unasked is often an advert or a trap, so the wallet never shows it by itself. Looking at one is safe: it only reads.
        </Hint>
        {strangers.length === 0 ? (
          <Hint>
            {recent.status === 'reading' && !recent.complete
              ? 'Looking through the past 7 days. Nothing so far.'
              : recent.error ? 'The past 7 days could not be read in full just now.' : 'Nothing arrived in the past 7 days from a token that is not on your list.'}
          </Hint>
        ) : null}
        {strangers.map((sender, index) => (
          <View key={sender.contract} style={[styles.token, index > 0 && styles.next]}>
            <Text style={styles.symbol}>Arrived from a token that is not on your list</Text>
            <Mono>{inGroups(sender.contract).join(' ')}</Mono>
            <Hint>{sender.events === 1 ? 'Once' : `${sender.events} times`} in the past 7 days. No name and no amount is shown until you have looked at it.</Hint>
            {refused?.at === sender.contract ? <Problem>{refused.message}</Problem> : null}
            <View style={styles.links}>
              <TextButton
                label={looking === sender.contract ? 'Checking' : 'Look at it'} disabled={looking !== null || full}
                onPress={() => void look({ contract: sender.contract, code: null, issuer: null, decimals: null, name: null, source: ARRIVED }, sender.contract, null)}
              />
              <TextButton label="Ignore" icon="close" onPress={() => store.ignore(sender.contract)} />
            </View>
          </View>
        ))}
        {tokens.ignored.length > 0 ? <Hint>{tokens.ignored.length === 1 ? '1 contract is' : `${tokens.ignored.length} contracts are`} ignored on this browser.</Hint> : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  token: { paddingTop: space.m, paddingBottom: space.xs },
  next: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: space.s },
  line: { flexDirection: 'row', alignItems: 'center' },
  coin: { width: 28, alignItems: 'center', marginRight: space.m },
  // Without a least width of zero a long line would push what stands after it off the page.
  names: { flex: 1, minWidth: 0 },
  symbol: { fontFamily: fonts.text, color: colors.text, fontSize: sizes.body, fontWeight: weights.bold },
  origin: { fontFamily: fonts.mono, color: colors.soft, fontSize: sizes.small, lineHeight: 18 },
  tag: { fontFamily: fonts.text, color: colors.faint, fontSize: 11, fontWeight: weights.strong, letterSpacing: 0.8 },
  amount: { fontFamily: fonts.display, color: colors.text, fontSize: sizes.body, fontWeight: weights.strong, marginLeft: space.m, ...figures },
  onList: { fontFamily: fonts.text, color: colors.faint, fontSize: sizes.hint, marginLeft: space.m },
  links: { flexDirection: 'row', flexWrap: 'wrap' },
  rowLabel: { fontFamily: fonts.text, color: colors.faint, fontSize: sizes.small, fontWeight: weights.strong, letterSpacing: 0.8, marginTop: space.m },
  strong: { fontWeight: weights.bold },
});
