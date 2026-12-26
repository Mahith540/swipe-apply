import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { alpha } from '../../design/Motif';
import { font, ink, usePaper } from '../../design/tokens';
import { Body, Mono, MonoBold } from '../../design/type';
import { SOURCE_LABEL, type Answer, type FillItem } from '../../lib/guided';
import { tick } from '../../lib/haptics';

/** Each question on their form and what goes in it. Unanswered ones get an input right here. */
export function PlanList({ items, onSave, writing, draftErrors, onRedraft }: { items: FillItem[]; onSave: (key: string, value: string) => void; writing: Set<string>; draftErrors?: Record<string, string>; onRedraft: (item: FillItem) => void }) {
  const p = usePaper();
  const shown = items.filter((i) => i.source !== 'voluntary');
  const optional = items.length - shown.length;
  return (
    <View>
      {shown.map((i) => (
        <PlanRow key={`${i.name}:${i.value ?? ''}`} item={i} onSave={onSave} writing={!!i.saveKey && writing.has(i.saveKey)} failed={i.saveKey ? draftErrors?.[i.saveKey] : undefined} onRedraft={onRedraft} />
      ))}
      {optional > 0 && (
        <Mono color={p.inkSoft} style={{ textTransform: 'none', marginTop: 10 }}>
          {optional} optional question{optional === 1 ? '' : 's'} (like gender or pronouns) left blank. Answer them on the form if you want to.
        </Mono>
      )}
    </View>
  );
}

function PlanRow({ item, onSave, writing, failed, onRedraft }: { item: FillItem; onSave: (key: string, value: string) => void; writing: boolean; failed?: string; onRedraft: (item: FillItem) => void }) {
  const p = usePaper();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.value ?? '');
  const canEdit = !!item.saveKey && item.kind !== 'file';
  const needs = item.value == null && item.source === 'you' && !writing;
  const typing = canEdit && (editing || needs);
  const save = (v: string) => {
    if (item.saveKey) onSave(item.saveKey, v);
    setEditing(false);
  };
  const tag = writing
    ? 'writing a draft for this job…'
    : item.value == null && item.source !== 'consent' ? (item.required ? 'needs you' : 'optional · left blank') : SOURCE_LABEL[item.source];

  return (
    <View style={[styles.answer, { borderColor: p.rule, alignItems: 'flex-start' }]}>
      <View style={{ flex: 1 }}>
        <Mono color={p.inkSoft} style={{ textTransform: 'none', letterSpacing: 0.3 }}>
          {item.label}
          {item.required ? ' *' : ''}
        </Mono>
        {typing && item.options?.length ? (
          <View style={[styles.choices, { marginTop: 6 }]}>
            {item.options.map((o) => (
              <Pressable key={o} onPress={() => save(o)} style={[styles.option, { borderColor: p.ink, backgroundColor: o === item.value ? ink.green.bg : 'transparent' }]}>
                <Body size={14} color={o === item.value ? ink.green.on : p.ink}>{o}</Body>
              </Pressable>
            ))}
          </View>
        ) : typing ? (
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onBlur={() => save(draft)}
            onSubmitEditing={() => save(draft)}
            multiline={item.kind === 'textarea'}
            placeholder={item.required ? 'needed for this form' : 'optional'}
            placeholderTextColor={alpha(p.ink, 0.35)}
            style={[styles.input, { color: p.ink, borderColor: needs && item.required ? ink.yellow.bg : p.ink }, item.kind === 'textarea' && { minHeight: 92 }]}
          />
        ) : (
          <Pressable onLongPress={() => canEdit && setEditing(true)} disabled={!canEdit}>
            <Body size={16} color={item.value == null ? p.inkSoft : p.ink} style={{ lineHeight: 22 }} numberOfLines={item.kind === 'textarea' ? 4 : 2}>
              {item.value ?? (item.source === 'consent' ? 'You tick this on the form' : '—')}
            </Body>
          </Pressable>
        )}
        <Mono color={item.value == null && item.required && item.source === 'you' ? ink.pink.bg : p.inkSoft} style={{ fontSize: 9, textTransform: 'none', letterSpacing: 0.2, marginTop: 3 }}>
          {tag}
          {canEdit && !typing ? ' · hold to change' : ''}
        </Mono>
        {failed && item.value == null && (
          <Pressable onPress={() => onRedraft(item)} hitSlop={8} style={{ marginTop: 4, alignSelf: 'flex-start' }}>
            <Mono color={p.inkSoft} style={{ textTransform: 'none' }}>
              Couldn’t write a draft: {failed} <Mono color={p.ink} style={{ textTransform: 'none', textDecorationLine: 'underline' }}>try again</Mono>
            </Mono>
          </Pressable>
        )}
        {item.source === 'written' && !typing && (
          <Pressable onPress={() => onRedraft(item)} hitSlop={8} style={{ marginTop: 4, alignSelf: 'flex-start' }}>
            <Mono color={p.ink} style={{ fontSize: 9, textTransform: 'none', textDecorationLine: 'underline' }}>write another draft</Mono>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function AnswerRow({ a, onSave }: { a: Answer; onSave: (key: string, value: string) => void }) {
  const p = usePaper();
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(a.value ?? ''); // rows are keyed by value, so a new value remounts with a fresh draft

  const copy = async () => {
    if (!a.value) return;
    await Clipboard.setStringAsync(a.value);
    tick();
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  const empty = a.value == null;
  const typing = a.editable && (editing || empty);

  return (
    <View style={[styles.answer, { borderColor: p.rule }]}>
      <View style={{ flex: 1 }}>
        <Mono color={p.inkSoft} style={{ textTransform: 'none', letterSpacing: 0.3 }}>{a.label}</Mono>
        {typing ? (
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onBlur={() => {
              onSave(a.key, draft);
              setEditing(false);
            }}
            onSubmitEditing={() => {
              onSave(a.key, draft);
              setEditing(false);
            }}
            multiline={a.key === 'note'}
            placeholder="add this"
            placeholderTextColor={alpha(p.ink, 0.35)}
            style={[styles.input, { color: p.ink, borderColor: empty ? ink.yellow.bg : p.ink }, a.key === 'note' && { minHeight: 92 }]}
          />
        ) : (
          <Pressable onPress={copy} onLongPress={() => a.editable && setEditing(true)}>
            <Body size={16} color={empty ? p.inkSoft : p.ink} style={{ lineHeight: 22 }}>{a.value ?? 'Not on your resume'}</Body>
          </Pressable>
        )}
        {a.hint && <Mono color={p.inkSoft} style={{ fontSize: 9, textTransform: 'none', letterSpacing: 0.2, marginTop: 3 }}>{a.hint}{a.editable && !typing ? ' · hold to edit' : ''}</Mono>}
      </View>
      {!typing && a.value != null && (
        <Pressable onPress={copy} hitSlop={8} accessibilityLabel={`Copy ${a.label}`} style={[styles.copy, { borderColor: p.ink, backgroundColor: copied ? ink.green.bg : 'transparent' }]}>
          <MonoBold color={copied ? ink.green.on : p.ink} style={{ fontSize: 9 }}>{copied ? 'copied' : 'copy'}</MonoBold>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  answer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1.5, borderStyle: 'dashed' },
  input: { fontFamily: font.body, fontSize: 16, borderWidth: 2, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, marginTop: 4, textAlignVertical: 'top' },
  copy: { borderWidth: 2, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 7 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  option: { borderWidth: 1.5, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
});
