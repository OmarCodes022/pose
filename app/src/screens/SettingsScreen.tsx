import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchTenantSettings, updateTenantSettings, type TenantSettings } from '../api/tenant';
import { fetchWaSessionStatus, type WaSessionStatus } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { AnimatedToggle, FadeSlideIn, PressableScale } from '../components/anim';
import type { SettingsStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// Per-group entrance delays (ms) that reproduce the design's staggered
// scrIn as the settings list mounts, top to bottom.
const STAGGER = 55;

// Settings home, ported 1:1 from the posé prototype (isSettings screen):
// eyebrow + serif title, a profile card, the app-language row, the AI
// kill-switch card, and two grouped row-lists ("Your studio" and
// "Connection & data") that navigate to the sub-screens. Rows whose
// target screens do not exist yet (app language, booking rules, address,
// SMS) render faithfully with a no-op press. All copy is the design's
// English strings; all data is the real API (tenant settings, wa-session).

const L = {
  settings: 'Settings',
  profile_role: 'Massage therapist · Paris',
  app_language: 'App language',
  kill_switch: 'AI kill switch',
  kill_switch_sub: 'Pause the AI on every conversation',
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

  const businessName = tenant?.business_name ?? ' ';
  const avatarLetter = businessName.trim().charAt(0).toUpperCase() || 'L';
  const appLang = LANG_LABELS[tenant?.app_locale ?? 'en'] ?? 'English';
  const ws = waStatus(wa);

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <FadeSlideIn delay={0} style={{ paddingHorizontal: 18, paddingBottom: 14 }}>
          <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 1.76, textTransform: 'uppercase', color: colors.t3 }}>
            {businessName}
          </Text>
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 31, letterSpacing: 0.2, marginTop: 3, color: colors.tx }}>{L.settings}</Text>
        </FadeSlideIn>

        {/* Profile card */}
        <FadeSlideIn
          delay={STAGGER}
          style={{ marginHorizontal: 18, marginBottom: 18, padding: 15, borderRadius: radius.xxl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 13 }}
        >
          <View style={{ width: 50, height: 50, borderRadius: radius.round, backgroundColor: colors.clayDim, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.serifMedium, fontSize: 22, color: colors.clay }}>{avatarLetter}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 16.5, fontFamily: fonts.bodyBold, color: colors.tx }}>{businessName}</Text>
            <Text style={{ fontSize: 12.5, color: colors.t3, marginTop: 1, fontFamily: fonts.body }}>{L.profile_role}</Text>
          </View>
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

        {/* AI kill switch */}
        {tenant && (
          <FadeSlideIn delay={STAGGER * 3}>
            <KillSwitchCard client={client} tenant={tenant} />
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
            <Row onPress={() => navigation.navigate('Address')} icon={<PinIcon />} title={L.set_addr} sub={L.set_addr_sub} />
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
    </View>
  );
}

function KillSwitchCard({ client, tenant }: { client: ReturnType<typeof useApiClient>; tenant: TenantSettings }) {
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const on = !tenant.ai_globally_paused;
  const accent = on ? colors.sage : colors.amber;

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
      style={{ marginHorizontal: 18, marginBottom: 20, paddingVertical: 14, paddingHorizontal: 15, borderRadius: radius.xxl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      <View style={{ width: 38, height: 38, borderRadius: radius.lg, backgroundColor: on ? 'rgba(168,198,160,0.18)' : 'rgba(226,192,138,0.18)', alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 15, height: 15, borderRadius: 5, borderWidth: 2, borderColor: accent }} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14.5, fontFamily: fonts.bodyBold, color: colors.tx }}>{L.kill_switch}</Text>
        <Text style={{ fontSize: 12, color: colors.t2, marginTop: 1, fontFamily: fonts.body }}>{L.kill_switch_sub}</Text>
      </View>
      <AnimatedToggle testID="ai-kill-switch" value={on} onPress={() => void toggle()} disabled={submitting} />
    </View>
  );
}

function Card({ children, style }: { children: ReactNode; style?: object }) {
  return (
    <View style={[{ marginHorizontal: 18, borderRadius: radius.xxl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }, style]}>
      {children}
    </View>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Text style={{ paddingHorizontal: 22, paddingBottom: 8, fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 1.43, textTransform: 'uppercase', color: colors.t3 }}>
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
