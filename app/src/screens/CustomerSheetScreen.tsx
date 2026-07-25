import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ApiClient } from '../api/client';
import { fetchCustomerDetail, updateCustomer } from '../api/customer';
import { useApiClient } from '../api/useApiClient';
import { PressScale, ScrIn } from '../components/anim';
import { BookingHistoryList } from '../components/BookingHistoryList';
import type { InboxStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// Customer sheet, ported 1:1 from the posé prototype (isCustomer screen):
// centred avatar/name/phone header, Call / Open chat / Block actions, the
// four booking stats, editable tag chips, an editable private-notes field,
// and past-visit history. Copy is the design's English L strings; data is
// the real /customers API. The design wraps the whole screen in the `scrIn`
// entrance (opacity 0->1 + translateY 8->0, .3s ease); here it is staggered
// section-by-section so the header, cards and tiles cascade in.
const L = {
  customer: 'Contact',
  call: 'Call',
  chat: 'Open chat',
  block: 'Block',
  unblock: 'Unblock',
  blocked_note: 'While blocked, the AI won’t reply and new messages stay hidden.',
  tags: 'Tags',
  add_tag: 'Add tag',
  notes: 'Private notes',
  notes_ph: 'Add a private note…',
  stat_total: 'Total',
  stat_done: 'Done',
  stat_no: 'No-shows',
  stat_cancel: 'Cancelled',
  history: 'History',
} as const;

// Stagger step (ms) between successive entrance elements.
const STEP = 45;

const TINTS = [
  { dim: colors.sageDim, hue: colors.sage },
  { dim: colors.clayDim, hue: colors.clay },
  { dim: colors.amberDim, hue: colors.amber },
  { dim: colors.blueDim, hue: colors.blue },
] as const;

function tintFor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return TINTS[h % TINTS.length];
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

type Nav = NativeStackNavigationProp<InboxStackParamList, 'CustomerSheet'>;

export function CustomerSheetScreen() {
  const route = useRoute<RouteProp<InboxStackParamList, 'CustomerSheet'>>();
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const { customerId, customerName } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['customer', customerId];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchCustomerDetail(client, customerId),
  });

  if (isLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.s0 }}>
        <ActivityIndicator color={colors.sage} />
      </View>
    );
  }

  if (isError || !data) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.s0 }}>
        <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load this customer.</Text>
      </View>
    );
  }

  const name = data.display_name ?? customerName;
  const invalidate = () => void queryClient.invalidateQueries({ queryKey });

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      {/* Sticky header (design: padding 8px 12px 10px, 1px bottom line). */}
      <ScrIn testID="customer-header" style={{ paddingTop: insets.top + 8, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        <Pressable onPress={() => navigation.goBack()} testID="customer-back" style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', paddingBottom: 3 }}>
          {/* Design uses a left arrow on Android (the reference platform) and a
              chevron on iOS: backIcon = android?'←':'‹'. */}
          <Text style={{ fontSize: Platform.OS === 'ios' ? 27 : 23, color: colors.sage, lineHeight: 27 }}>{Platform.OS === 'ios' ? '‹' : '←'}</Text>
        </Pressable>
        <Text style={{ fontSize: 17, fontFamily: fonts.bodyBold, color: colors.tx }}>{L.customer}</Text>
      </ScrIn>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 28 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScrIn delay={STEP}>
          <ProfileHeader name={name} phone={data.phone_number} role={data.vip_note} />
        </ScrIn>

        {data.blocked && (
          <ScrIn delay={STEP * 2} style={{ margin: 18, marginTop: 14, marginBottom: 0, flexDirection: 'row', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 13, backgroundColor: 'rgba(229,143,130,0.12)', borderWidth: 1, borderColor: 'rgba(229,143,130,0.3)' }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger, marginTop: 4 }} />
            <Text style={{ flex: 1, fontSize: 12.5, color: colors.t2, lineHeight: 18, fontFamily: fonts.body }}>{L.blocked_note}</Text>
          </ScrIn>
        )}

        <ScrIn delay={STEP * 2}>
          <ActionRow
            phone={data.phone_number}
            blocked={data.blocked}
            onChat={() => navigation.goBack()}
            client={client}
            customerId={customerId}
            onChanged={invalidate}
          />
        </ScrIn>

        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 4 }}>
          <StatBlock label={L.stat_total} value={data.visit_count + data.no_show_count + data.expired_count} color={colors.tx} delay={STEP * 3} />
          <StatBlock label={L.stat_done} value={data.visit_count} color={colors.sage} delay={STEP * 3 + 40} />
          <StatBlock label={L.stat_no} value={data.no_show_count} color={colors.danger} delay={STEP * 3 + 80} />
          <StatBlock label={L.stat_cancel} value={data.expired_count} color={colors.t2} delay={STEP * 3 + 120} />
        </View>

        <ScrIn delay={STEP * 4} style={{ paddingHorizontal: 18, paddingTop: 16 }}>
          <SectionLabel>{L.tags}</SectionLabel>
          <TagsEditor tags={data.tags} client={client} customerId={customerId} onChanged={invalidate} />
        </ScrIn>

        <ScrIn delay={STEP * 5} style={{ paddingHorizontal: 18, paddingTop: 16 }}>
          <SectionLabel>{L.notes}</SectionLabel>
          <NotesEditor notes={data.notes} client={client} customerId={customerId} onChanged={invalidate} />
        </ScrIn>

        <ScrIn delay={STEP * 6} style={{ paddingHorizontal: 18, paddingTop: 18 }}>
          <SectionLabel>{L.history}</SectionLabel>
          <BookingHistoryList bookings={data.bookings} />
        </ScrIn>
      </ScrollView>
    </View>
  );
}

function ProfileHeader({ name, phone, role }: { name: string; phone: string; role: string | null }) {
  const tint = tintFor(name);
  return (
    <View style={{ paddingTop: 22, paddingHorizontal: 18, paddingBottom: 4, alignItems: 'center' }}>
      <View style={{ width: 82, height: 82, borderRadius: radius.round, backgroundColor: tint.dim, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: 32, color: tint.hue }}>{initialsFor(name)}</Text>
      </View>
      <Text style={{ fontFamily: fonts.serifMedium, fontSize: 25, color: colors.tx, marginTop: 12 }}>{name}</Text>
      {/* Design shows a "role" line here (e.g. "Regular · Paris 11e"); the API
          has no role field, so we surface the VIP note in that slot when set. */}
      {!!role && (
        <Text style={{ fontSize: 12.5, color: colors.t3, marginTop: 2, fontFamily: fonts.body, textAlign: 'center' }}>{role}</Text>
      )}
      <Text style={{ fontFamily: fonts.mono, fontSize: 13.5, color: colors.t2, marginTop: 8, letterSpacing: 0.27 }}>{phone}</Text>
    </View>
  );
}

function ActionRow({
  phone,
  blocked,
  onChat,
  client,
  customerId,
  onChanged,
}: {
  phone: string;
  blocked: boolean;
  onChat: () => void;
  client: ApiClient;
  customerId: string;
  onChanged: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  async function toggleBlock() {
    setSubmitting(true);
    try {
      await updateCustomer(client, customerId, { blocked: !blocked });
      onChanged();
    } finally {
      setSubmitting(false);
    }
  }

  const blockColor = blocked ? colors.danger : colors.t2;

  return (
    <View style={{ flexDirection: 'row', gap: 9, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 4 }}>
      <ActionButton onPress={() => void Linking.openURL(`tel:${phone}`)} label={L.call} labelColor={colors.t2}>
        <View style={{ width: 18, height: 18, borderRadius: 6, borderBottomLeftRadius: 2, borderWidth: 2, borderColor: colors.sage }} />
      </ActionButton>
      <ActionButton onPress={onChat} label={L.chat} labelColor={colors.t2}>
        <View style={{ width: 19, height: 16, borderRadius: 6, borderBottomLeftRadius: 2, borderWidth: 2, borderColor: colors.blue }} />
      </ActionButton>
      <ActionButton onPress={() => void toggleBlock()} disabled={submitting} testID="customer-block" label={blocked ? L.unblock : L.block} labelColor={blockColor}>
        <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: blockColor, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: -1, top: 7, width: 20, height: 2, backgroundColor: blockColor, transform: [{ rotate: '45deg' }] }} />
        </View>
      </ActionButton>
    </View>
  );
}

function ActionButton({
  onPress,
  label,
  labelColor,
  children,
  disabled,
  testID,
}: {
  onPress: () => void;
  label: string;
  labelColor: string;
  children: ReactNode;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      containerStyle={{ flex: 1 }}
      style={{ alignItems: 'center', gap: 6, paddingVertical: 13, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}
    >
      {children}
      <Text style={{ fontSize: 12, fontFamily: fonts.bodySemibold, color: labelColor }}>{label}</Text>
    </PressScale>
  );
}

function StatBlock({ label, value, color, delay }: { label: string; value: number; color: string; delay: number }) {
  return (
    <ScrIn delay={delay} style={{ flex: 1 }}>
      <View style={{ alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}>
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: 22, color }}>{value}</Text>
        <Text style={{ fontSize: 10, fontFamily: fonts.bodyBold, letterSpacing: 0.3, textTransform: 'uppercase', color: colors.t3, marginTop: 2 }}>{label}</Text>
      </View>
    </ScrIn>
  );
}

// Editable tag chips: clay pills with an inline ✕, plus a dashed "add" field.
// Local state mirrors the design's optimistic edits; each change is persisted
// through updateCustomer and then invalidated so the query re-syncs.
function TagsEditor({
  tags,
  client,
  customerId,
  onChanged,
}: {
  tags: string[];
  client: ApiClient;
  customerId: string;
  onChanged: () => void;
}) {
  // Seeded from the fetched tags; edits are optimistic and then persisted,
  // so local state stays the source of truth for the field.
  const [list, setList] = useState<string[]>(tags);
  const [draft, setDraft] = useState('');

  function commit(next: string[]) {
    setList(next);
    void updateCustomer(client, customerId, { tags: next }).then(onChanged);
  }

  function addTag() {
    const value = draft.trim();
    if (!value || list.includes(value)) {
      setDraft('');
      return;
    }
    commit([...list, value]);
    setDraft('');
  }

  function removeTag(index: number) {
    commit(list.filter((_, i) => i !== index));
  }

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, alignItems: 'center' }}>
      {list.map((tag, index) => (
        <View
          key={tag}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.clayDim, borderWidth: 1, borderColor: 'rgba(221,165,136,0.25)', paddingVertical: 6, paddingLeft: 11, paddingRight: 8, borderRadius: 9 }}
        >
          <Text style={{ fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.clay }}>{tag}</Text>
          <PressScale onPress={() => removeTag(index)} testID={`tag-remove-${tag}`} hitSlop={6} activeScale={0.8}>
            <Text style={{ fontSize: 12, color: colors.clay, opacity: 0.7 }}>✕</Text>
          </PressScale>
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.field, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line2, borderRadius: 9, paddingVertical: 5, paddingLeft: 11, paddingRight: 6 }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={addTag}
          placeholder={L.add_tag}
          placeholderTextColor={colors.t3}
          returnKeyType="done"
          testID="tag-input"
          style={{ width: 88, padding: 0, fontSize: 12.5, color: colors.tx, fontFamily: fonts.body }}
        />
        <PressScale onPress={addTag} testID="tag-add" activeScale={0.88} style={{ width: 22, height: 22, borderRadius: 7, backgroundColor: colors.clayDim, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 16, lineHeight: 18, color: colors.clay }}>+</Text>
        </PressScale>
      </View>
    </View>
  );
}

// Editable private notes: a multiline field persisted on blur.
function NotesEditor({
  notes,
  client,
  customerId,
  onChanged,
}: {
  notes: string | null;
  client: ApiClient;
  customerId: string;
  onChanged: () => void;
}) {
  const [value, setValue] = useState(notes ?? '');

  function commit() {
    if (value === (notes ?? '')) return;
    void updateCustomer(client, customerId, { notes: value }).then(onChanged);
  }

  return (
    <TextInput
      value={value}
      onChangeText={setValue}
      onBlur={commit}
      placeholder={L.notes_ph}
      placeholderTextColor={colors.t3}
      multiline
      testID="notes-input"
      style={{ minHeight: 74, textAlignVertical: 'top', backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 13, paddingVertical: 12, paddingHorizontal: 14, fontSize: 13.5, color: colors.t2, lineHeight: 20, fontFamily: fonts.body }}
    />
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 1.3, textTransform: 'uppercase', color: colors.t3, marginBottom: 8 }}>
      {children}
    </Text>
  );
}
