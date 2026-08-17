import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { type ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ApiClient } from '../api/client';
import { fetchCustomerDetail, useUpdateCustomer } from '../api/customer';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { PressScale, ScrIn } from '../components/anim';
import { Avatar } from '../components/Avatar';
import { BookingHistoryList } from '../components/BookingHistoryList';
import { ErrorState } from '../components/ErrorState';
import '../i18n';
import type { InboxStackParamList } from '../navigation/types';
import { colors, em, fonts, radius } from '../theme';
import { addressLine } from '../utils/address';
import { historyStats } from '../utils/bookingDisplay';

// Customer sheet, ported 1:1 from the posé prototype (isCustomer screen):
// centred avatar/name/phone header with the language + client-since meta
// line, Call / Open chat / Block actions, the four booking stats, editable
// tag chips, an editable private-notes field, and past-visit history.
// Copy comes from the i18n resources; data is the real /customers API.
// Tags/notes/blocked persist through the optimistic PATCH mutation
// (useUpdateCustomer) and roll back if the server rejects. The design
// wraps the whole screen in the `scrIn` entrance (opacity 0->1 +
// translateY 8->0, .3s ease); here it is staggered section-by-section so
// the header, cards and tiles cascade in.

// Stagger step (ms) between successive entrance elements.
const STEP = 45;

// Design metaLine: `lang + ' · ' + since_label + ' ' + since` ("FR ·
// client since mars 2023"). Language is the conversation's active
// language; the since date is the customer's created_at, shown as month
// + year (formatted in the app language, not the device locale). Either
// half drops out when the API has no value.
function metaLineOf(
  activeLanguage: string | null | undefined,
  createdAt: string | null | undefined,
  t: TFunction,
  sinceFmt: Intl.DateTimeFormat,
): string {
  const parts: string[] = [];
  if (activeLanguage) parts.push(activeLanguage.toUpperCase());
  if (createdAt) {
    const created = new Date(createdAt);
    if (!Number.isNaN(created.getTime())) parts.push(`${t('since')} ${sinceFmt.format(created)}`);
  }
  return parts.join(' · ');
}

// The design's Call action is a real tel: link; strip everything but
// digits and + exactly like the prototype's telHref (spaces break the
// dialer handoff on some Android dialers).
function telHrefOf(phone: string): string {
  return `tel:${phone.replace(/[^+\d]/g, '')}`;
}

type Nav = NativeStackNavigationProp<InboxStackParamList, 'CustomerSheet'>;

export function CustomerSheetScreen() {
  const { t, i18n } = useTranslation();
  const route = useRoute<RouteProp<InboxStackParamList, 'CustomerSheet'>>();
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const { customerId, customerName } = route.params;
  const client = useApiClient();

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['customer', customerId],
    queryFn: () => fetchCustomerDetail(client, customerId),
  });
  // The history list needs the CURRENT studio address to fall back on for
  // rows with no snapshot, and to judge whether a snapshot is PREVIOUS
  // (ADDRESS_CHANGE.md section 7) - same tenant query every other address
  // consumer uses, so it is already warm from the ['tenant'] cache.
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  const currentAddress = addressLine(tenant?.addr_street, tenant?.addr_zip, tenant?.addr_city);

  // The "client since" date follows the app language, not the device locale.
  const lang = i18n.language;
  const sinceFmt = useMemo(() => new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric' }), [lang]);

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
        <ErrorState error={error} onRetry={() => void refetch()} />
      </View>
    );
  }

  // Show the server-resolved name (override -> saved contact name -> WhatsApp
  // push name -> number). Fall back to the raw override, then the route param,
  // for a backend that predates the resolved_name field.
  const name = data.resolved_name ?? data.display_name ?? customerName;
  // The four tiles are derived from the SAME booking rows the history
  // list renders (utils/bookingDisplay.historyStats), so the numbers can
  // never disagree with the rows below - checklist 8.
  const stats = historyStats(data.bookings);

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      {/* Sticky header (design: padding 8px 12px 10px, 1px bottom line). */}
      <ScrIn testID="customer-header" style={{ paddingTop: insets.top + 8, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        <Pressable onPress={() => navigation.goBack()} testID="customer-back" style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', paddingBottom: 3 }}>
          {/* Design uses a left arrow on Android (the reference platform) and a
              chevron on iOS: backIcon = android?'←':'‹'. */}
          <Text style={{ fontSize: Platform.OS === 'ios' ? 27 : 23, color: colors.sage, lineHeight: 27 }}>{Platform.OS === 'ios' ? '‹' : '←'}</Text>
        </Pressable>
        <Text style={{ fontSize: 17, fontFamily: fonts.bodyBold, color: colors.tx }}>{t('customer')}</Text>
      </ScrIn>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 28 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScrIn delay={STEP}>
          <ProfileHeader
            name={name}
            photoUrl={data.photo_url}
            phone={data.phone_number}
            role={data.vip_note}
            metaLine={metaLineOf(data.active_language, data.created_at, t, sinceFmt)}
            client={client}
            customerId={customerId}
          />
        </ScrIn>

        {data.blocked && (
          <ScrIn delay={STEP * 2} style={{ margin: 18, marginTop: 14, marginBottom: 0, flexDirection: 'row', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.cardSm, backgroundColor: colors.dangerDim, borderWidth: 1, borderColor: 'rgba(229,143,130,0.3)' }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger, marginTop: 4 }} />
            <Text style={{ flex: 1, fontSize: 12.5, color: colors.t2, lineHeight: 18.125, fontFamily: fonts.body }}>{t('blocked_note')}</Text>
          </ScrIn>
        )}

        <ScrIn delay={STEP * 2}>
          <ActionRow
            phone={data.phone_number}
            blocked={data.blocked}
            onChat={() => navigation.goBack()}
            client={client}
            customerId={customerId}
          />
        </ScrIn>

        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 4 }}>
          <StatBlock label={t('stat_total')} value={stats.total} color={colors.tx} delay={STEP * 3} />
          <StatBlock label={t('stat_done')} value={stats.done} color={colors.sage} delay={STEP * 3 + 40} />
          <StatBlock label={t('stat_no')} value={stats.no} color={colors.danger} delay={STEP * 3 + 80} />
          <StatBlock label={t('stat_cancel')} value={stats.cancel} color={colors.t2} delay={STEP * 3 + 120} />
        </View>

        <ScrIn delay={STEP * 4} style={{ paddingHorizontal: 18, paddingTop: 16 }}>
          <SectionLabel>{t('tags')}</SectionLabel>
          <TagsEditor tags={data.tags} client={client} customerId={customerId} />
        </ScrIn>

        <ScrIn delay={STEP * 5} style={{ paddingHorizontal: 18, paddingTop: 16 }}>
          <SectionLabel>{t('notes')}</SectionLabel>
          <NotesEditor notes={data.notes} client={client} customerId={customerId} />
        </ScrIn>

        <ScrIn delay={STEP * 6} style={{ paddingHorizontal: 18, paddingTop: 18 }}>
          <SectionLabel>{t('history')}</SectionLabel>
          <BookingHistoryList bookings={data.bookings} currentAddress={currentAddress} />
        </ScrIn>
      </ScrollView>
    </View>
  );
}

function ProfileHeader({
  name,
  photoUrl,
  phone,
  role,
  metaLine,
  client,
  customerId,
}: {
  name: string;
  photoUrl: string | null | undefined;
  phone: string;
  role: string | null;
  metaLine: string;
  client: ApiClient;
  customerId: string;
}) {
  const queryClient = useQueryClient();
  const mutation = useUpdateCustomer(client, customerId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);

  // Tap the name to rename the contact. Saved as display_name (optimistic via
  // useUpdateCustomer), then the inbox is invalidated so the new name shows
  // everywhere it's used - list rows, chat header, bookings.
  function commit() {
    setEditing(false);
    const value = draft.trim();
    if (!value || value === name) return;
    mutation.mutate(
      { display_name: value },
      { onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['conversations'] }) },
    );
  }

  return (
    <View style={{ paddingTop: 22, paddingHorizontal: 18, paddingBottom: 4, alignItems: 'center' }}>
      {/* The contact's WhatsApp photo, or the neutral silhouette placeholder
          when there is none (Avatar draws both). */}
      <Avatar name={name} photoUrl={photoUrl} size={82} />
      {/* editable name (tap to rename -> saved as the display_name override) */}
      {editing ? (
        <TextInput
          testID="customer-name-input"
          value={draft}
          onChangeText={setDraft}
          onBlur={commit}
          onSubmitEditing={commit}
          autoFocus
          returnKeyType="done"
          placeholder={phone}
          placeholderTextColor={colors.t3}
          style={{ fontFamily: fonts.serifMedium, fontSize: 25, color: colors.tx, marginTop: 12, textAlign: 'center', minWidth: 180, borderBottomWidth: 1, borderBottomColor: colors.line2, paddingVertical: 1 }}
        />
      ) : (
        <Pressable
          testID="customer-name-edit"
          onPress={() => {
            setDraft(name);
            setEditing(true);
          }}
          hitSlop={8}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 12 }}
        >
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 25, color: colors.tx }}>{name}</Text>
          {/* View-drawn pencil affordance (the app draws glyphs with Views; no emoji). */}
          <View style={{ width: 13, height: 13, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 12, height: 3.5, borderRadius: 1.5, backgroundColor: colors.t3, transform: [{ rotate: '-45deg' }] }} />
          </View>
        </Pressable>
      )}
      {/* Design shows a "role" line here (e.g. "Regular · Paris 11e"); the API
          has no role field, so we surface the VIP note in that slot when set. */}
      {!!role && (
        <Text style={{ fontSize: 12.5, color: colors.t3, marginTop: 2, fontFamily: fonts.body, textAlign: 'center' }}>{role}</Text>
      )}
      <Text style={{ fontFamily: fonts.mono, fontSize: 13.5, color: colors.t2, marginTop: 8, letterSpacing: em(13.5, 0.02) }}>{phone}</Text>
      {/* Design meta line: 12px t3, 5px under the phone. */}
      {!!metaLine && (
        <Text testID="customer-meta" style={{ fontSize: 12, color: colors.t3, marginTop: 5, fontFamily: fonts.body }}>{metaLine}</Text>
      )}
    </View>
  );
}

function ActionRow({
  phone,
  blocked,
  onChat,
  client,
  customerId,
}: {
  phone: string;
  blocked: boolean;
  onChat: () => void;
  client: ApiClient;
  customerId: string;
}) {
  const { t } = useTranslation();
  // Optimistic: the banner + label flip immediately and roll back if the
  // PATCH fails.
  const mutation = useUpdateCustomer(client, customerId);
  const blockColor = blocked ? colors.danger : colors.t2;

  return (
    <View style={{ flexDirection: 'row', gap: 9, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 4 }}>
      <ActionButton onPress={() => void Linking.openURL(telHrefOf(phone))} label={t('call')} labelColor={colors.t2}>
        <View style={{ width: 18, height: 18, borderRadius: 6, borderBottomLeftRadius: 2, borderWidth: 2, borderColor: colors.sage }} />
      </ActionButton>
      <ActionButton onPress={onChat} label={t('chat')} labelColor={colors.t2}>
        <View style={{ width: 19, height: 16, borderRadius: 6, borderBottomLeftRadius: 2, borderWidth: 2, borderColor: colors.blue }} />
      </ActionButton>
      <ActionButton
        onPress={() => mutation.mutate({ blocked: !blocked })}
        disabled={mutation.isPending}
        testID="customer-block"
        label={blocked ? t('unblock') : t('block')}
        labelColor={blockColor}
      >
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
      style={{ alignItems: 'center', gap: 6, paddingVertical: 13, borderRadius: radius.card, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}
    >
      {children}
      <Text style={{ fontSize: 12, fontFamily: fonts.bodySemibold, color: labelColor }}>{label}</Text>
    </PressScale>
  );
}

function StatBlock({ label, value, color, delay }: { label: string; value: number; color: string; delay: number }) {
  return (
    <ScrIn delay={delay} style={{ flex: 1 }}>
      <View style={{ alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4, borderRadius: radius.cardSm, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}>
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: 22, color }}>{value}</Text>
        <Text style={{ fontSize: 10, fontFamily: fonts.bodyBold, letterSpacing: em(10, 0.03), textTransform: 'uppercase', color: colors.t3, marginTop: 2 }}>{label}</Text>
      </View>
    </ScrIn>
  );
}

// Editable tag chips: clay pills with an inline ✕, plus a dashed "add"
// field committing on Enter AND on the + press. The chips render straight
// from the query cache; useUpdateCustomer patches the cache optimistically
// so edits appear instantly and revert on server rejection.
function TagsEditor({ tags, client, customerId }: { tags: string[]; client: ApiClient; customerId: string }) {
  const { t } = useTranslation();
  const mutation = useUpdateCustomer(client, customerId);
  const [draft, setDraft] = useState('');

  function addTag() {
    const value = draft.trim();
    setDraft('');
    if (!value || tags.includes(value)) return;
    mutation.mutate({ tags: [...tags, value] });
  }

  function removeTag(index: number) {
    mutation.mutate({ tags: tags.filter((_, i) => i !== index) });
  }

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, alignItems: 'center' }}>
      {tags.map((tag, index) => (
        <View
          key={tag}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.clayDim, borderWidth: 1, borderColor: 'rgba(221,165,136,0.25)', paddingVertical: 6, paddingLeft: 11, paddingRight: 8, borderRadius: radius.tag }}
        >
          <Text style={{ fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.clay }}>{tag}</Text>
          <PressScale onPress={() => removeTag(index)} testID={`tag-remove-${tag}`} hitSlop={6} activeScale={0.8}>
            <Text style={{ fontSize: 12, color: colors.clay, opacity: 0.7 }}>✕</Text>
          </PressScale>
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.field, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line2, borderRadius: radius.tag, paddingVertical: 5, paddingLeft: 11, paddingRight: 6 }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={addTag}
          placeholder={t('add_tag')}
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

// Editable private notes: a multiline field persisted on blur through the
// optimistic mutation; the draft snaps back to the saved value when the
// server rejects the edit.
function NotesEditor({ notes, client, customerId }: { notes: string | null; client: ApiClient; customerId: string }) {
  const { t } = useTranslation();
  const mutation = useUpdateCustomer(client, customerId);
  const [value, setValue] = useState(notes ?? '');

  function commit() {
    if (value === (notes ?? '')) return;
    mutation.mutate({ notes: value }, { onError: () => setValue(notes ?? '') });
  }

  return (
    <TextInput
      value={value}
      onChangeText={setValue}
      onBlur={commit}
      placeholder={t('notes_ph')}
      placeholderTextColor={colors.t3}
      multiline
      testID="notes-input"
      style={{ minHeight: 74, textAlignVertical: 'top', backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.cardSm, paddingVertical: 12, paddingHorizontal: 14, fontSize: 13.5, color: colors.t2, lineHeight: 20.25, fontFamily: fonts.body }}
    />
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: em(11, 0.12), textTransform: 'uppercase', color: colors.t3, marginBottom: 8 }}>
      {children}
    </Text>
  );
}
