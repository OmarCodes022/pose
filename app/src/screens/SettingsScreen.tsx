import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchServices } from '../api/services';
import { fetchTenantSettings, updateTenantSettings, type TenantSettings } from '../api/tenant';
import { fetchWaSessionStatus, type WaSessionStatus } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { AnimatedToggle, FadeSlideIn, PressableScale, SheetUp } from '../components/anim';
import type { SettingsStackParamList } from '../navigation/types';
import { colors, em, fonts, label, radius, text } from '../theme';

// Per-group entrance delays (ms) that reproduce the design's staggered
// scrIn as the settings list mounts, top to bottom.
const STAGGER = 55;

// Settings home, ported 1:1 from the posé prototype (isSettings screen):
// eyebrow + serif title, a profile card, the app-language row, the AI
// kill-switch card, and two grouped row-lists ("Your studio" and
// "Connection & data") that navigate to the sub-screens. While the AI is
// blocked (no active service, or no address - derived from the tenant +
// services queries) the kill-switch row becomes the design's danger
// "AI unavailable" route row with a "Finish setup ›" action instead of a
// toggle. All copy is the design's English strings; all data is the real
// API (tenant settings, services, wa-session).

const L = {
  settings: 'Settings',
  profile_placeholder: 'Add your role and city',
  profile_edit_title: 'Edit profile',
  profile_name: 'Studio name',
  profile_name_ph: 'Chez Amélie',
  profile_role: 'Role',
  profile_role_ph: 'Massage therapist',
  profile_city: 'City',
  profile_city_ph: 'Paris',
  cancel: 'Cancel',
  save: 'Save',
  app_language: 'App language',
  kill_switch: 'AI kill switch',
  kill_switch_sub: 'Pause the AI on every conversation',
  ai_unavail: 'AI unavailable',
  ai_blocked_cta: 'Finish setup',
  ai_blocked_why:
    'Your AI needs at least one service and your address before it can reply. Without them it would quote prices it does not have, or send clients nowhere.',
  set_business: 'Your studio',
  set_services: 'Services',
  set_services_sub: 'Prices, durations, buffers',
  set_hours: 'Availability',
  set_hours_sub: 'Weekly hours & exceptions',
  set_flow: 'Conversation flow',
  set_flow_sub: 'Steps the AI follows',
  set_ai: 'AI & languages',
  set_ai_sub: 'Personality, tone, whitelist',
  set_rules: 'Booking rules',
  set_rules_sub: 'Confirmation window, timeouts, overbooking',
  set_addr: 'Address & access',
  set_addr_sub: 'Sent only after a client confirms',
  set_addr_sub_pub: 'Shared on request by the AI',
  set_connection: 'Connection & data',
  set_wa: 'WhatsApp',
  set_sms: 'SMS',
  set_sms_sub: 'Dedicated line & session',
  sms_not_connected: 'Not connected',
  set_privacy: 'Data & privacy',
  set_privacy_sub: 'Export, deletion, retention',
  sign_out: 'Sign out',
} as const;

const LANG_LABELS: Record<string, string> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  pt: 'Português',
  ru: 'Русский',
};

const WA_LABELS: Record<NonNullable<WaSessionStatus['status']>, string> = {
  linked: 'Linked',
  connecting: 'Connecting…',
  disconnected: 'Disconnected',
  banned: 'Banned',
};

function waStatus(wa: WaSessionStatus | undefined): { color: string; label: string } {
  const s = wa?.status ?? 'disconnected';
  const color = s === 'disconnected' ? colors.danger : s === 'linked' ? colors.sage : colors.amber;
  return { color, label: WA_LABELS[s] };
}

type SettingsNav = NativeStackNavigationProp<SettingsStackParamList, 'SettingsHome'>;

export function SettingsScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<SettingsNav>();
  const { signOut } = useAuth();

  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  const { data: wa } = useQuery({ queryKey: ['wa-session'], queryFn: () => fetchWaSessionStatus(client) });
  const { data: services } = useQuery({ queryKey: ['services', 'all'], queryFn: () => fetchServices(client, true) });
  const [editingProfile, setEditingProfile] = useState(false);

  const businessName = tenant?.business_name ?? ' ';
  const avatarLetter = businessName.trim().charAt(0).toUpperCase() || 'L';
  const appLang = LANG_LABELS[tenant?.app_locale ?? 'en'] ?? 'English';
  const ws = waStatus(wa);
  // "Role · City" from real data, falling back gracefully when either is null.
  const subtitle = [tenant?.role, tenant?.city].filter(Boolean).join(' · ') || L.profile_placeholder;

  // The blocked-AI gate (design: aiBlocked = noServices || noAddress).
  // Active services only - inactive ones cannot be booked, so they do not
  // unblock the AI. Each side is derived only once its query has resolved,
  // so the danger row never flashes while loading.
  const noServices = services !== undefined && !services.some((s) => s.active);
  const noAddress = tenant !== undefined && !tenant.business_address?.trim();
  const blockedTarget: 'Services' | 'Address' | null = noServices ? 'Services' : noAddress ? 'Address' : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <FadeSlideIn delay={0} style={{ paddingHorizontal: 18, paddingBottom: 14 }}>
          <Text style={[label, { letterSpacing: em(text.label, 0.16) }]}>{businessName}</Text>
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: text.screenTitle, letterSpacing: 0.2, marginTop: 3, color: colors.tx }}>{L.settings}</Text>
        </FadeSlideIn>

        {/* Profile card - tap to edit name / role / city */}
        <FadeSlideIn delay={STAGGER}>
          <PressableScale
            testID="edit-profile"
            onPress={() => setEditingProfile(true)}
            style={{ marginHorizontal: 18, marginBottom: 18, padding: 15, borderRadius: radius.cardLg, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 13 }}
          >
            <View style={{ width: 50, height: 50, borderRadius: radius.round, backgroundColor: colors.clayDim, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.serifMedium, fontSize: 22, color: colors.clay }}>{avatarLetter}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ fontSize: 16.5, fontFamily: fonts.bodyBold, color: colors.tx }}>{businessName}</Text>
              <Text numberOfLines={1} style={{ fontSize: 12.5, color: colors.t3, marginTop: 1, fontFamily: fonts.body }}>{subtitle}</Text>
            </View>
            <Text style={{ color: colors.t3, fontSize: 19, marginLeft: 7 }}>›</Text>
          </PressableScale>
        </FadeSlideIn>

        {/* App language */}
        <FadeSlideIn delay={STAGGER * 2}>
          <Card style={{ marginBottom: 20 }}>
            <Row
              onPress={() => navigation.navigate('AppLanguage')}
              icon={<GlobeIcon />}
              title={L.app_language}
              trailing={<Text style={{ fontSize: 13, color: colors.t3, fontFamily: fonts.bodySemibold }}>{appLang}</Text>}
            />
          </Card>
        </FadeSlideIn>

        {/* AI kill switch - or, while the AI is blocked, the danger route row */}
        {tenant && (
          <FadeSlideIn delay={STAGGER * 3}>
            <KillSwitchCard
              client={client}
              tenant={tenant}
              blockedTarget={blockedTarget}
              onFinishSetup={(target) => navigation.navigate(target)}
            />
          </FadeSlideIn>
        )}

        {/* Your studio */}
        <FadeSlideIn delay={STAGGER * 4}>
          <SectionLabel>{L.set_business}</SectionLabel>
          <Card style={{ marginBottom: 18 }}>
            <Row onPress={() => navigation.navigate('Services')} icon={<CircleIcon dim={colors.sageDim} hue={colors.sage} />} title={L.set_services} sub={L.set_services_sub} />
            <Divider />
            <Row onPress={() => navigation.navigate('Hours')} icon={<ClockIcon />} title={L.set_hours} sub={L.set_hours_sub} />
            <Divider />
            <Row onPress={() => navigation.navigate('FlowEditor')} icon={<FlowIcon />} title={L.set_flow} sub={L.set_flow_sub} />
            <Divider />
            <Row onPress={() => navigation.navigate('TenantSettings')} icon={<BubbleIcon />} title={L.set_ai} sub={L.set_ai_sub} />
            <Divider />
            <Row onPress={() => navigation.navigate('Rules')} icon={<RulesIcon />} title={L.set_rules} sub={L.set_rules_sub} />
            <Divider />
            {/* Subtitle reflects the current address-sharing choice (design addrSubLabel). */}
            <Row
              onPress={() => navigation.navigate('Address')}
              icon={<PinIcon />}
              title={L.set_addr}
              sub={tenant?.address_visibility === 'public' ? L.set_addr_sub_pub : L.set_addr_sub}
            />
          </Card>
        </FadeSlideIn>

        {/* Connection & data */}
        <FadeSlideIn delay={STAGGER * 5}>
          <SectionLabel>{L.set_connection}</SectionLabel>
          <Card style={{ marginBottom: 22 }}>
            <Row
              onPress={() => navigation.navigate('WhatsAppStatus')}
              icon={<WhatsAppIcon />}
              title={L.set_wa}
              subNode={<StatusLine color={ws.color} label={ws.label} />}
            />
            <Divider />
            <Row
              onPress={() => navigation.navigate('SmsSettings')}
              icon={<SmsIcon />}
              title={L.set_sms}
              subNode={<StatusLine color={colors.t3} label={L.sms_not_connected} />}
            />
            <Divider />
            <Row onPress={() => navigation.navigate('DataPrivacy')} icon={<LockIcon />} title={L.set_privacy} sub={L.set_privacy_sub} />
          </Card>
        </FadeSlideIn>

        {/* Sign out */}
        <FadeSlideIn delay={STAGGER * 6} style={{ alignItems: 'center' }}>
          <PressableScale onPress={() => void signOut()} style={{ paddingVertical: 8, paddingHorizontal: 16 }}>
            <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.danger }}>{L.sign_out}</Text>
          </PressableScale>
        </FadeSlideIn>
      </ScrollView>
      {editingProfile && tenant && (
        <ProfileEditSheet client={client} tenant={tenant} onClose={() => setEditingProfile(false)} onSaved={() => setEditingProfile(false)} />
      )}
    </View>
  );
}

// Bottom-sheet editor for the studio profile: name (business_name), role
// and city. Saves all three via updateTenantSettings; role / city persist
// as null when blank.
function ProfileEditSheet({
  client,
  tenant,
  onClose,
  onSaved,
}: {
  client: ReturnType<typeof useApiClient>;
  tenant: TenantSettings;
  onClose: () => void;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(tenant.business_name);
  const [role, setRole] = useState(tenant.role ?? '');
  const [city, setCity] = useState(tenant.city ?? '');
  const [submitting, setSubmitting] = useState(false);
  const canSave = name.trim().length > 0 && !submitting;

  async function handleSave() {
    if (!canSave) return;
    setSubmitting(true);
    try {
      await updateTenantSettings(client, {
        business_name: name.trim(),
        role: role.trim() || null,
        city: city.trim() || null,
      });
      void queryClient.invalidateQueries({ queryKey: ['tenant'] });
      onSaved();
    } finally {
      setSubmitting(false);
    }
  }

  const fieldStyle = { backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14.5, color: colors.tx, fontFamily: fonts.body } as const;
  const labelStyle = { fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3, marginBottom: 6 } as const;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 40, justifyContent: 'flex-end' }}
    >
      <Pressable onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,5,5,0.55)' }} />
      <SheetUp style={{ backgroundColor: colors.s2, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderTopColor: colors.line2, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18 }}>
        <View style={{ width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line2, alignSelf: 'center', marginTop: 4, marginBottom: 12 }} />
        <Text style={{ fontSize: 12.5, fontFamily: fonts.bodyBold, letterSpacing: 0.5, textTransform: 'uppercase', color: colors.t3, marginBottom: 12 }}>{L.profile_edit_title}</Text>
        <Text style={labelStyle}>{L.profile_name}</Text>
        <TextInput testID="profile-name" style={fieldStyle} value={name} onChangeText={setName} placeholder={L.profile_name_ph} placeholderTextColor={colors.t3} />
        <Text style={[labelStyle, { marginTop: 12 }]}>{L.profile_role}</Text>
        <TextInput testID="profile-role" style={fieldStyle} value={role} onChangeText={setRole} placeholder={L.profile_role_ph} placeholderTextColor={colors.t3} />
        <Text style={[labelStyle, { marginTop: 12 }]}>{L.profile_city}</Text>
        <TextInput testID="profile-city" style={fieldStyle} value={city} onChangeText={setCity} placeholder={L.profile_city_ph} placeholderTextColor={colors.t3} />
        <View style={{ flexDirection: 'row', gap: 9, marginTop: 16 }}>
          <PressableScale
            onPress={onClose}
            disabled={submitting}
            style={{ paddingVertical: 13, paddingHorizontal: 18, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2 }}
          >
            <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.t2 }}>{L.cancel}</Text>
          </PressableScale>
          <PressableScale
            testID="profile-save"
            onPress={() => void handleSave()}
            disabled={!canSave}
            style={{ flex: 1, paddingVertical: 13, borderRadius: 13, backgroundColor: colors.sage, alignItems: 'center', opacity: canSave ? 1 : 0.5 }}
          >
            <Text style={{ fontSize: 14.5, fontFamily: fonts.bodyBold, color: colors.bg }}>{L.save}</Text>
          </PressableScale>
        </View>
      </SheetUp>
    </KeyboardAvoidingView>
  );
}

// The AI kill-switch row. Normally a sage/amber icon + a toggle writing
// ai_globally_paused; while the AI is blocked (setup incomplete) it becomes
// the design's danger variant: "AI unavailable" title, the blocked-why
// explainer, and a "Finish setup ›" route to the missing screen instead of
// a toggle (prototype killRow* + pillAction).
function KillSwitchCard({
  client,
  tenant,
  blockedTarget,
  onFinishSetup,
}: {
  client: ReturnType<typeof useApiClient>;
  tenant: TenantSettings;
  blockedTarget: 'Services' | 'Address' | null;
  onFinishSetup: (target: 'Services' | 'Address') => void;
}) {
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const blocked = blockedTarget !== null;
  const on = !tenant.ai_globally_paused && !blocked;
  const accent = blocked ? colors.danger : on ? colors.sage : colors.amber;
  const iconBg = blocked ? 'rgba(229,143,130,0.16)' : on ? 'rgba(168,198,160,0.18)' : 'rgba(226,192,138,0.18)';

  async function toggle() {
    setSubmitting(true);
    try {
      await updateTenantSettings(client, { ai_globally_paused: on });
      void queryClient.invalidateQueries({ queryKey: ['tenant'] });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View
      style={{ marginHorizontal: 18, marginBottom: 20, paddingVertical: 14, paddingHorizontal: 15, borderRadius: radius.cardLg, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      <View style={{ width: 38, height: 38, borderRadius: radius.chip, backgroundColor: iconBg, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 15, height: 15, borderRadius: 5, borderWidth: 2, borderColor: accent }} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: text.bubble, fontFamily: fonts.bodyBold, color: blocked ? colors.danger : colors.tx }}>
          {blocked ? L.ai_unavail : L.kill_switch}
        </Text>
        <Text style={{ fontSize: 12, color: colors.t2, marginTop: 1, lineHeight: 16.8, fontFamily: fonts.body }}>
          {blocked ? L.ai_blocked_why : L.kill_switch_sub}
        </Text>
      </View>
      {blocked ? (
        <PressableScale
          testID="ai-finish-setup"
          onPress={() => onFinishSetup(blockedTarget)}
          hitSlop={6}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
        >
          <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, color: colors.danger }}>{L.ai_blocked_cta} ›</Text>
        </PressableScale>
      ) : (
        <AnimatedToggle testID="ai-kill-switch" value={on} onPress={() => void toggle()} disabled={submitting} />
      )}
    </View>
  );
}

function Card({ children, style }: { children: ReactNode; style?: object }) {
  return (
    <View style={[{ marginHorizontal: 18, borderRadius: radius.cardLg, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }, style]}>
      {children}
    </View>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Text style={[label, { paddingHorizontal: 22, paddingBottom: 8, letterSpacing: em(text.label, 0.13) }]}>
      {children}
    </Text>
  );
}

function Divider() {
  return <View style={{ height: 1, backgroundColor: colors.line, marginLeft: 62 }} />;
}

function Row({ onPress, icon, title, sub, subNode, trailing }: { onPress: () => void; icon: ReactNode; title: string; sub?: string; subNode?: ReactNode; trailing?: ReactNode }) {
  return (
    <PressableScale onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 14, paddingHorizontal: 15 }}>
      {icon}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{title}</Text>
        {subNode ?? (sub ? <Text style={{ fontSize: 12, color: colors.t3, marginTop: 1, fontFamily: fonts.body }}>{sub}</Text> : null)}
      </View>
      {trailing}
      <Text style={{ color: colors.t3, fontSize: 19, marginLeft: 7 }}>›</Text>
    </PressableScale>
  );
}

// The status sub-line under a connection row: a small dot plus a coloured
// label (WhatsApp "Linked", SMS honest "Not connected"), matching the
// design's dot+label construction beneath the row title.
function StatusLine({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Text style={{ fontSize: 12, color, fontFamily: fonts.bodySemibold }}>{label}</Text>
    </View>
  );
}

// --- CSS-drawn icons, ported as nested Views (matching the prototype) ---

function IconBox({ bg, children }: { bg: string; children: ReactNode }) {
  return <View style={{ width: 34, height: 34, borderRadius: radius.md, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>{children}</View>;
}

function CircleIcon({ dim, hue }: { dim: string; hue: string }) {
  return (
    <IconBox bg={dim}>
      <View style={{ width: 15, height: 15, borderRadius: radius.round, borderWidth: 2, borderColor: hue }} />
    </IconBox>
  );
}

function GlobeIcon() {
  return (
    <IconBox bg="rgba(240,232,214,0.07)">
      <View style={{ width: 17, height: 17, borderRadius: radius.round, borderWidth: 2, borderColor: colors.t2, overflow: 'hidden' }}>
        <View style={{ position: 'absolute', left: 6.5, top: -1, width: 1.6, height: 17, backgroundColor: colors.t2, opacity: 0.65 }} />
        <View style={{ position: 'absolute', top: 6.5, left: -1, width: 17, height: 1.6, backgroundColor: colors.t2, opacity: 0.65 }} />
      </View>
    </IconBox>
  );
}

function ClockIcon() {
  return (
    <IconBox bg={colors.blueDim}>
      <View style={{ width: 16, height: 16, borderRadius: radius.round, borderWidth: 2, borderColor: colors.blue }}>
        <View style={{ position: 'absolute', left: 6.5, top: 3, width: 1.6, height: 5, backgroundColor: colors.blue, borderRadius: 1 }} />
      </View>
    </IconBox>
  );
}

function FlowIcon() {
  return (
    <IconBox bg={colors.clayDim}>
      <View style={{ alignItems: 'center', gap: 2.5 }}>
        <View style={{ width: 5, height: 5, borderRadius: radius.round, backgroundColor: colors.clay }} />
        <View style={{ width: 5, height: 5, borderRadius: radius.round, backgroundColor: colors.clay, marginLeft: 7 }} />
        <View style={{ width: 5, height: 5, borderRadius: radius.round, backgroundColor: colors.clay }} />
      </View>
    </IconBox>
  );
}

function BubbleIcon() {
  return (
    <IconBox bg={colors.amberDim}>
      <View style={{ width: 16, height: 13, borderWidth: 2, borderColor: colors.amber, borderRadius: 5, borderBottomLeftRadius: 2 }} />
    </IconBox>
  );
}

function RulesIcon() {
  return (
    <IconBox bg={colors.blueDim}>
      <View style={{ width: 15, height: 15, borderRadius: 4, borderWidth: 2, borderColor: colors.blue }}>
        <View style={{ position: 'absolute', left: 5.5, top: 2, width: 2, height: 6, backgroundColor: colors.blue, borderRadius: 1 }} />
        <View style={{ position: 'absolute', left: 5.5, top: 6, width: 5, height: 2, backgroundColor: colors.blue, borderRadius: 1 }} />
      </View>
    </IconBox>
  );
}

function PinIcon() {
  return (
    <IconBox bg={colors.clayDim}>
      <View style={{ width: 15, height: 15, backgroundColor: colors.clay, borderRadius: 8, borderBottomLeftRadius: 0, transform: [{ rotate: '-45deg' }], alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 5, height: 5, borderRadius: radius.round, backgroundColor: colors.s1, transform: [{ rotate: '45deg' }] }} />
      </View>
    </IconBox>
  );
}

function WhatsAppIcon() {
  return (
    <IconBox bg={colors.sageDim}>
      <View style={{ width: 16, height: 16, borderRadius: 6, borderWidth: 2, borderColor: colors.sage }}>
        <View style={{ position: 'absolute', right: -3, bottom: -3, width: 7, height: 7, borderRadius: radius.round, backgroundColor: colors.sage, borderWidth: 2, borderColor: colors.s1 }} />
      </View>
    </IconBox>
  );
}

function SmsIcon() {
  return (
    <IconBox bg={colors.blueDim}>
      <View style={{ width: 16, height: 14, borderWidth: 2, borderColor: colors.blue, borderRadius: 5, borderBottomLeftRadius: 2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 1.5 }}>
        <View style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: colors.blue }} />
        <View style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: colors.blue }} />
        <View style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: colors.blue }} />
      </View>
    </IconBox>
  );
}

function LockIcon() {
  return (
    <IconBox bg="rgba(240,232,214,0.07)">
      <View style={{ width: 13, height: 13, borderRadius: 3, borderWidth: 2, borderColor: colors.t2 }}>
        <View style={{ position: 'absolute', left: '50%', top: -5, marginLeft: -4, width: 8, height: 7, borderWidth: 2, borderColor: colors.t2, borderBottomWidth: 0, borderTopLeftRadius: 5, borderTopRightRadius: 5 }} />
      </View>
    </IconBox>
  );
}
