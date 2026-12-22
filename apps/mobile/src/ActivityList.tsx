// What came in and went out lately, newest first. Each line is what a token contract itself wrote
// on the network, and opens its transaction on the explorer. The network keeps these records for
// about seven days: for anything older the explorer is the place to look.
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { TESTNET, explorerLink, formatUnits, truncateMiddle } from '@jayx/core';
import type { ActivityItem, ActivityKind, ActivityState } from '@jayx/core';
import { colors, figures, fonts, radius, sizes, space, weights } from './theme';
import { Card, Heading, Hint, Problem, Progress, TextButton } from './ui';

/** How many lines show before "Show all". */
const FIRST_LINES = 5;
/** How long the network keeps the records this list is read from. */
const KEPT = 'the past 7 days';

const WORDS: Record<ActivityKind, { title: string; sign: string; mark: string }> = {
  received: { title: 'Received', sign: '+', mark: '\u2193' },
  sent: { title: 'Sent', sign: '\u2212', mark: '\u2191' },
  made: { title: 'Added', sign: '+', mark: '+' },
  destroyed: { title: 'Removed', sign: '\u2212', mark: '\u2212' },
};

const when = (time: number | null): string => (time === null
  ? ''
  : new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }));

function detail(item: ActivityItem): string {
  if (item.kind === 'received') return `From ${truncateMiddle(item.other ?? '', 5, 4)}`;
  if (item.kind === 'sent') return `To ${truncateMiddle(item.other ?? '', 5, 4)}`;
  return item.kind === 'made' ? 'Newly made' : 'Destroyed';
}

/** `hiddenAs` is shown in place of every amount while the balances are hidden. */
export function ActivityCard({ state, hiddenAs, onRead }: { state: ActivityState; hiddenAs: string | null; onRead: () => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? state.items : state.items.slice(0, FIRST_LINES);
  const reading = state.status !== 'ready';
  return (
    <Card>
      <Heading>Activity</Heading>
      {shown.map((item) => {
        const words = WORDS[item.kind];
        const amount = hiddenAs ?? `${words.sign}${formatUnits(item.units, item.token.decimals)}`;
        const time = when(item.at);
        return (
          <Pressable
            key={item.id} accessibilityRole="link" style={styles.line}
            accessibilityLabel={`${words.title} ${hiddenAs ?? formatUnits(item.units, item.token.decimals)} ${item.token.symbol}. ${detail(item)}. ${time}. Opens the transaction on the explorer.`}
            onPress={() => void Linking.openURL(explorerLink(TESTNET, 'tx', item.hash))}
          >
            <Text style={styles.mark}>{words.mark}</Text>
            <View style={styles.middle}>
              <Text style={styles.title}>{words.title}</Text>
              <Text style={styles.detail} numberOfLines={1}>{detail(item)}</Text>
            </View>
            <View style={styles.side}>
              <Text style={styles.amount}>{amount} <Text style={styles.unit}>{item.token.symbol}</Text></Text>
              <Text style={styles.detail}>{time}</Text>
            </View>
          </Pressable>
        );
      })}
      {state.items.length > FIRST_LINES ? (
        <TextButton label={all ? 'Show fewer' : `Show all ${state.items.length}`} onPress={() => setAll(!all)} />
      ) : null}
      {reading ? (
        <Progress>Reading {KEPT} from the network: {Math.round(state.covered * 100)}% read.</Progress>
      ) : state.error ? (
        <>
          <Problem>Not all of {KEPT} could be read, so something may be missing here.</Problem>
          <TextButton label="Read the rest" onPress={onRead} />
        </>
      ) : (
        <Hint>
          {state.items.length === 0 ? `Nothing came in or went out in ${KEPT}. ` : `This is ${KEPT}. `}
          The network keeps these records no longer than that. Anything older is on the explorer.
        </Hint>
      )}
    </Card>
  );
}

const text = { fontFamily: fonts.text };

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: space.s, borderBottomWidth: 1, borderBottomColor: colors.line },
  mark: {
    ...text, width: 32, height: 32, lineHeight: 32, textAlign: 'center', borderRadius: radius.m, overflow: 'hidden', marginRight: space.m,
    color: colors.text, backgroundColor: colors.raised, fontSize: sizes.input, fontWeight: weights.bold,
  },
  middle: { flex: 1, flexShrink: 1, marginRight: space.m },
  title: { ...text, color: colors.text, fontSize: sizes.body, fontWeight: weights.strong, lineHeight: 21 },
  detail: { ...text, color: colors.faint, fontSize: sizes.small, lineHeight: 17 },
  side: { alignItems: 'flex-end' },
  amount: { ...text, ...figures, color: colors.text, fontSize: sizes.body, fontWeight: weights.strong, lineHeight: 21 },
  unit: { ...text, color: colors.faint, fontSize: sizes.small, fontWeight: weights.strong },
});
