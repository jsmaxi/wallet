// The DeFi Hub: other projects on Stellar, by kind, and the person's own links beside them.
//
// Every line opens another project's site in a new tab. Nothing is shown inside the wallet: a site
// inside the wallet's page would have no address bar, so nobody could see which site it is, and most
// of these sites refuse to be shown inside another page anyway. The site's name stands on every line
// for the same reason.
//
// The wallet does not connect to these sites and vouches for none of them. The screen says so first.
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { HUB_LINKS_MAX, HUB_NAME_MAX, typeHubName } from '@jayx/core';
import type { OwnHubLink } from '@jayx/core';
import { hub, useOwnHubLinks } from '../hub';
import { HUB_GROUPS, hubGroup, hubListed } from '../hubList';
import type { HubGroupId } from '../hubList';
import { Icon } from '../icons';
import { colors, fonts, sizes, space, weights } from '../theme';
import { Button, Card, Field, Heading, Hint, Notice, Problem, Screen, TextButton, Title } from '../ui';

/** Opens a site in a new tab that cannot reach back into the wallet and is not told where the visit came from. */
function openOutside(url: string) {
  const page = globalThis as { open?: (url: string, target: string, features: string) => unknown };
  if (Platform.OS === 'web' && typeof page.open === 'function') page.open(url, '_blank', 'noopener,noreferrer');
  else void Linking.openURL(url);
}

function Line({ name, host, note, first, onPress }: { name: string; host: string; note?: string; first: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link" accessibilityLabel={`${name}. Opens ${host} in a new tab`} onPress={onPress}
      style={({ pressed }) => [styles.line, !first && styles.lineNext, pressed && styles.lineDown]}
    >
      <View style={styles.lineSign}><Icon name="asterisk" size={16} tone="link" /></View>
      <View style={styles.lineWords}>
        <Text style={styles.lineName} numberOfLines={1}>{name}{note ? <Text style={styles.lineNote}>  {note}</Text> : null}</Text>
        <Text style={styles.lineHost} numberOfLines={1}>{host}</Text>
      </View>
      <Icon name="external" size={18} tone="soft" />
    </Pressable>
  );
}

export function Hub({ group, onGroup, onClose }: { group: HubGroupId; onGroup: (group: HubGroupId) => void; onClose: () => void }) {
  const own = useOwnHubLinks();
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  // What was removed, said in the place of the own links.
  const [gone, setGone] = useState('');
  // The address of the own link that waits for a second press to be removed.
  const [removing, setRemoving] = useState<string | null>(null);

  // Another group starts with an empty form.
  useEffect(() => { setName(''); setLink(''); setProblem(''); setSaid(''); setGone(''); setRemoving(null); }, [group]);

  const shown = hubGroup(group);
  const listed = hubListed(group);
  const mine = own.filter((item) => item.group === group);
  const full = own.length >= HUB_LINKS_MAX;

  function save() {
    const result = hub.add(group, name, link);
    if (!result.ok) { setProblem(result.message); return; }
    setName(''); setLink(''); setProblem(''); setGone('');
    setSaid(`${result.link.name} was added. It opens ${result.link.host}.`);
  }

  function remove(item: OwnHubLink) {
    hub.remove(item.group, item.url);
    setRemoving(null);
    setSaid('');
    setGone(`${item.name} was removed.`);
  }

  return (
    <Screen foot={<Button label="Back to the wallet" kind="quiet" onPress={onClose} />}>
      <Title>DeFi Hub</Title>
      <Notice tone="caution" icon="warning">
        These are other projects&apos; sites. This wallet has not audited or checked them, does not endorse them and is not sponsored by them. Use them at your own risk.
      </Notice>

      {/* The kinds as tabs, in rows, so every kind is in view at once. */}
      <View accessibilityRole="tablist" accessibilityLabel="Kind" style={styles.tabs}>
        {HUB_GROUPS.map((item) => {
          const on = item.id === group;
          return (
            <Pressable
              key={item.id} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: on }} aria-selected={on}
              onPress={() => onGroup(item.id)}
              style={({ pressed }) => [styles.tab, pressed && styles.tabDown]}
            >
              <Text style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1}>{item.label}</Text>
              {on ? <View style={styles.tabMark} /> : null}
            </Pressable>
          );
        })}
        <View style={styles.tabRest} />
      </View>

      {/* The chosen kind's list belongs to the tabs: no second line between the two. */}
      <View style={styles.panel}>
        <View style={styles.head}>
          <Icon name={shown.icon} size={20} tone="soft" />
          <View style={styles.headWords}><Heading>{shown.label}</Heading></View>
        </View>
        <Hint>{shown.about}</Hint>

        {/* The person's own links of this kind come first. The part is not there until there is one. */}
        {mine.length > 0 ? (
          <View style={styles.part}>
            <Text style={styles.partLabel} accessibilityRole="header">ADDED BY YOU</Text>
            {mine.map((item, index) => (
              <View key={item.url}>
                <Line name={item.name} host={item.host} first={index === 0} onPress={() => openOutside(item.url)} />
                {removing === item.url ? (
                  <View style={styles.links}>
                    <TextButton label="Yes, remove" spoken={`Yes, remove ${item.name}`} onPress={() => remove(item)} />
                    <TextButton label="Keep" spoken={`Keep ${item.name}`} onPress={() => setRemoving(null)} />
                  </View>
                ) : (
                  <View style={styles.links}>
                    <TextButton label="Remove" spoken={`Remove ${item.name}`} icon="close" onPress={() => { setRemoving(item.url); setSaid(''); setGone(''); }} />
                  </View>
                )}
              </View>
            ))}
          </View>
        ) : null}
        {/* What was removed is said where it stood. */}
        {gone ? <Hint>{gone}</Hint> : null}

        {mine.length > 0 && listed.length > 0 ? <Text style={[styles.partLabel, styles.partNext]} accessibilityRole="header">LISTED BY THE WALLET</Text> : null}
        {listed.length === 0 ? <Hint>Nothing is listed here yet. It is coming later.</Hint> : null}
        <View style={mine.length > 0 ? null : styles.list}>
          {listed.map((item, index) => (
            <Line key={item.url} name={item.name} host={item.host} note={item.note} first={index === 0} onPress={() => openOutside(item.url)} />
          ))}
        </View>
        {listed.length > 0 ? <Hint>In no particular order. Being listed here is not a recommendation.</Hint> : null}
        <Hint>This test wallet cannot connect to these sites. They take other wallets, and most of them run on the main network, with real money.</Hint>
      </View>

      <Card>
        <Heading>Add a link under {shown.label}</Heading>
        <Hint>Kept on this browser only. Nobody checks a link you add, so take it from a source you trust and read the site&apos;s name on the line it makes.</Hint>
        <Field label="Name" value={name} onChangeText={(text) => { setName(typeHubName(text)); setProblem(''); }} placeholder={shown.example} exact disabled={full} />
        <Hint>Up to {HUB_NAME_MAX} letters, digits and spaces.</Hint>
        <Field label="Link" value={link} onChangeText={(text) => { setLink(text); setProblem(''); }} placeholder="https://app.example.com" exact disabled={full} />
        {problem ? <Problem>{problem}</Problem> : null}
        {full ? <Hint>You can add at most {HUB_LINKS_MAX} links. Remove one first.</Hint> : null}
        <Button label="Save the link" kind="primary" disabled={full || name.trim() === '' || link.trim() === ''} onPress={save} />
        {said && !problem ? <Hint>{said}</Hint> : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // The kinds as tabs. All nine never fit one row of the page's column, so they stand five to a row,
  // like the tiles on the first screen. Each tab carries a piece of the line its row stands on, and
  // the chosen one a heavier mark over that line. An empty piece closes the last row, so its line
  // runs to the edge too.
  tabs: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.l },
  tab: {
    width: '20%', minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xs,
    borderBottomWidth: 1, borderBottomColor: colors.line,
  },
  tabDown: { backgroundColor: colors.raised },
  tabMark: { position: 'absolute', left: 0, right: 0, bottom: -1, height: 2, backgroundColor: colors.text },
  tabRest: { flexGrow: 1, minHeight: 44, borderBottomWidth: 1, borderBottomColor: colors.line },
  tabText: { fontFamily: fonts.text, color: colors.soft, fontSize: sizes.label, fontWeight: weights.strong },
  tabTextOn: { color: colors.text },
  panel: { paddingTop: space.l },
  head: { flexDirection: 'row', alignItems: 'center' },
  headWords: { flex: 1, minWidth: 0, marginLeft: space.s },
  list: { marginTop: space.s },
  // One project: its name, the site it opens, and the sign for a new tab.
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: space.s },
  lineNext: { borderTopWidth: 1, borderTopColor: colors.line },
  lineDown: { backgroundColor: colors.raised },
  // The two parts of a kind's list, where there are two: the person's own links, then the wallet's.
  part: { marginTop: space.m },
  partLabel: { fontFamily: fonts.text, color: colors.faint, fontSize: sizes.small, fontWeight: weights.strong, letterSpacing: 0.8 },
  partNext: { marginTop: space.l },
  // The mark in front of a project: ours, the same for every line, and nobody's logo.
  lineSign: { marginRight: space.s },
  lineWords: { flex: 1, minWidth: 0, marginRight: space.m },
  lineName: { fontFamily: fonts.text, color: colors.text, fontSize: sizes.body, fontWeight: weights.bold },
  lineNote: { fontFamily: fonts.text, color: colors.soft, fontSize: sizes.small, fontWeight: weights.regular },
  lineHost: { fontFamily: fonts.mono, color: colors.soft, fontSize: sizes.small, marginTop: 2 },
  links: { flexDirection: 'row', flexWrap: 'wrap' },
});
