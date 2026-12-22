// Contacts: the person's own names for addresses. Add one, change it, remove it, or remove them all.
// Everything here stays on this browser. A name is a label and proves nothing, and the screen says so.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CONTACTS_MAX, CONTACT_NAME_MAX, inGroups, parseAddress, typeContactName } from '@jayx/core';
import type { Contact } from '@jayx/core';
import { contacts, useContacts } from '../contacts';
import { colors, fonts, sizes, space, weights } from '../theme';
import { Button, Card, Field, Heading, Hint, Mono, Notice, Problem, Screen, TextButton, Title } from '../ui';

export function Contacts({ onClose }: { onClose: () => void }) {
  const list = useContacts();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  // The address of the contact being changed. Null: the form adds a new one.
  const [changing, setChanging] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  // What waits for a second press: one contact's address, or all of them.
  const [removing, setRemoving] = useState<string | 'all' | null>(null);

  function start(contact: Contact | null) {
    setChanging(contact ? contact.address : null);
    setName(contact ? contact.name : '');
    setAddress(contact ? contact.address : '');
    setProblem('');
    setRemoving(null);
  }

  // A secret key must never stay on the screen or in memory: the field is emptied at once.
  function onAddress(text: string) {
    const parsed = parseAddress(text);
    if (!parsed.ok && parsed.problem === 'secret-key') {
      setAddress('');
      setProblem(`${parsed.message} The field was emptied.`);
      return;
    }
    setAddress(text);
    setProblem('');
  }

  function save() {
    const result = changing === null ? contacts.add(name, address) : contacts.change(changing, { name, address });
    if (!result.ok) {
      if (result.problem === 'secret-key') setAddress('');
      setProblem(result.message);
      return;
    }
    setSaid(changing === null ? `${result.contact.name} was saved.` : `${result.contact.name} was changed.`);
    start(null);
  }

  function remove(contact: Contact) {
    contacts.remove(contact.address);
    if (changing === contact.address) start(null);
    setRemoving(null);
    setSaid(`${contact.name} was removed.`);
  }

  function removeAll() {
    const count = contacts.clear();
    start(null);
    setSaid(count === 1 ? 'The contact was removed.' : `All ${count} contacts were removed.`);
  }

  const full = changing === null && list.length >= CONTACTS_MAX;

  return (
    <Screen foot={<Button label="Back to the wallet" kind="quiet" onPress={onClose} />}>
      <Title>Contacts</Title>
      <Hint>Your own names for addresses you use. Kept on this browser only.</Hint>
      <Notice tone="caution">
        A name is only a label you typed. The wallet cannot tell whether a saved address is the right one, and a payment to a wrong address cannot be taken back. Check the address when you save it, and again when you pay.
      </Notice>

      <Card>
        <Heading>{changing === null ? 'Add a contact' : 'Change the contact'}</Heading>
        <Field label="Name" value={name} onChangeText={(text) => { setName(typeContactName(text)); setProblem(''); }} placeholder="Alice" exact disabled={full} />
        <Hint>Up to {CONTACT_NAME_MAX} letters, digits and spaces.</Hint>
        <Field label="Address" value={address} onChangeText={onAddress} placeholder="G… or C…" tall disabled={full} />
        {problem ? <Problem>{problem}</Problem> : null}
        {full ? <Hint>The list holds at most {CONTACTS_MAX} contacts. Remove one first.</Hint> : null}
        <Button label={changing === null ? 'Save the contact' : 'Save the change'} kind="primary" disabled={full || name.trim() === '' || address.trim() === ''} onPress={save} />
        {changing !== null ? <Button label="Leave it as it was" kind="quiet" onPress={() => start(null)} /> : null}
        {said && !problem ? <Hint>{said}</Hint> : null}
      </Card>

      <Card>
        <Heading>{list.length === 0 ? 'No contacts yet' : list.length === 1 ? '1 contact' : `${list.length} contacts`}</Heading>
        {list.length === 0 ? <Hint>A saved contact can be picked in Send, and its name shows in the review and in the activity list.</Hint> : null}
        {list.map((contact, index) => (
          <View key={contact.address} style={[styles.contact, index > 0 && styles.contactNext]}>
            <Text style={styles.name}>{contact.name}</Text>
            <Hint>{contact.kind === 'account' ? 'An account address' : 'A contract address: a smart wallet or another contract'}</Hint>
            <Mono>{inGroups(contact.address).join(' ')}</Mono>
            {removing === contact.address ? (
              <View style={styles.links}>
                <TextButton label={`Yes, remove ${contact.name}`} onPress={() => remove(contact)} />
                <TextButton label="Keep" onPress={() => setRemoving(null)} />
              </View>
            ) : (
              <View style={styles.links}>
                <TextButton label="Change" icon="pencil" onPress={() => { start(contact); setSaid(''); }} />
                <TextButton label="Remove" icon="close" onPress={() => setRemoving(contact.address)} />
              </View>
            )}
          </View>
        ))}
        {list.length > 0 ? (
          <View style={styles.all}>
            {removing === 'all' ? (
              <>
                <Hint>{list.length === 1 ? 'This removes the contact' : `This removes all ${list.length} contacts`} from this browser. It cannot be undone.</Hint>
                <View style={styles.links}>
                  <TextButton label="Yes, remove all" onPress={removeAll} />
                  <TextButton label="Keep them" onPress={() => setRemoving(null)} />
                </View>
              </>
            ) : (
              <TextButton label="Remove all contacts" onPress={() => setRemoving('all')} />
            )}
          </View>
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  contact: { paddingTop: space.m, paddingBottom: space.xs },
  contactNext: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: space.s },
  name: { fontFamily: fonts.text, color: colors.text, fontSize: sizes.body, fontWeight: weights.bold },
  links: { flexDirection: 'row', flexWrap: 'wrap' },
  all: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: space.s, paddingTop: space.s },
});
