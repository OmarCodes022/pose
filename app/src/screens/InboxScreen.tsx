import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchConversations, type AiStatus, type ConversationSummary } from '../api/conversations';
import { fetchTenantSettings, updateTenantSettings, type TenantSettings } from '../api/tenant';
import { fetchWaSessionStatus } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import type { InboxStackParamList, RootTabParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// Inbox, ported 1:1 from the posé prototype (isInbox screen): eyebrow +
// serif title, an optional WhatsApp-offline banner, the AI kill-switch
// card, filter chips, and the conversation list with tinted initials
// avatars, AI-status dots and per-row channel/unread badges. All copy is
// the design's English strings; all data is the real API (conversations,
// tenant settings, wa-session).

// Design copy (L.* English). i18n is a separate concern; the app renders
// English, matching the prototype's default locale.
const L = {
  inbox: 'Inbox',
  inbox_offline: 'WhatsApp disconnected — your AI is offline',
  wa_reconnect: 'Reconnect',
  ai_active: 'AI is active',
  ai_paused: 'AI paused',
  autoreply: 'Auto-replying to {n} conversations',
  paused_sub: 'You are answering every chat yourself',
  f_all: 'All',
  f_unread: 'Unread',
  f_needs: 'Needs you',
  search_ph: 'Search conversations',
  search_none: 'No matches',
  needs_summary: '{n} awaiting your approval',
  needs_approval: 'Approve',
} as const;

// Per-conversation avatar tint. The design assigns one of four hues per
// customer; we derive a stable hue from the name so it stays consistent
// across renders without a backend field.
const TINTS = [
  { dim: colors.sageDim, hue: colors.sage },
  { dim: colors.clayDim, hue: colors.clay },
  { dim: colors.amberDim, hue: colors.amber },
  { dim: colors.blueDim, hue: colors.blue },
] as const;

const AI_STATUS_COLOR: Record<AiStatus, string> = {
  auto: colors.sage,
  paused: colors.amber,
  manual: colors.blue,
};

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

type InboxNav = NativeStackNavigationProp<InboxStackParamList, 'InboxList'>;
type Filter = 'all' | 'unread' | 'needs';

export function InboxScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<InboxNav>();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => fetchConversations(client),
  });
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  const { data: wa } = useQuery({ queryKey: ['wa-session'], queryFn: () => fetchWaSessionStatus(client) });

  const waOffline = wa?.status === 'disconnected' || wa?.status === 'banned';
  const conversations = data ?? [];
  // A "paused" conversation is one the AI has handed back for the owner
  // to approve/answer - the design's "needs you" state.
  const needsCount = conversations.filter((c) => c.ai_status === 'paused').length;
  const searching = query.trim().length > 0;
  const q = query.trim().toLowerCase();
  const byFilter =
    filter === 'unread'
      ? conversations.filter((c) => c.unread_count > 0)
      : filter === 'needs'
        ? conversations.filter((c) => c.ai_status === 'paused')
        : conversations;
  const visible = searching
    ? byFilter.filter(
        (c) =>
          (c.customer_name ?? '').toLowerCase().includes(q) ||
          (c.last_message_preview ?? '').toLowerCase().includes(q),
      )
    : byFilter;

  const tabNav = navigation.getParent<BottomTabNavigationProp<RootTabParamList>>();
  const goSettings = () => tabNav?.navigate('Settings');
  // initial: false puts SettingsHome underneath WhatsAppStatus in the
  // Settings stack, so the WhatsApp screen's back button returns to the
  // Settings list. Without it, WhatsAppStatus becomes the stack's root and
  // Back falls through to the previous tab (the "can't get back to
  // Settings after linking" bug).
  const goWhatsApp = () => tabNav?.navigate('Settings', { screen: 'WhatsAppStatus', initial: false });

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: 14 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.sage} />}
      >
        {/* Header */}
        <View style={{ paddingHorizontal: 22, paddingBottom: 12, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 1.76, textTransform: 'uppercase', color: colors.t3 }}>
              {tenant?.business_name ?? ' '}
            </Text>
            <Text style={{ fontFamily: fonts.serifMedium, fontSize: 31, letterSpacing: 0.2, marginTop: 3, color: colors.tx }}>{L.inbox}</Text>
          </View>
          <Pressable
            onPress={goSettings}
            style={{ width: 42, height: 42, borderRadius: radius.round, backgroundColor: colors.clayDim, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontFamily: fonts.serifMedium, fontSize: 18, color: colors.clay }}>
              {(tenant?.owner_name ?? tenant?.business_name ?? 'L').trim().charAt(0).toUpperCase()}
            </Text>
          </Pressable>
        </View>

        {/* Search */}
        <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 10 }}>
            <View style={{ width: 12, height: 12, borderRadius: radius.round, borderWidth: 2, borderColor: colors.t3 }} />
            <TextInput
              testID="inbox-search"
              value={query}
              onChangeText={setQuery}
              placeholder={L.search_ph}
              placeholderTextColor={colors.t3}
              style={{ flex: 1, minWidth: 0, fontSize: 14, color: colors.tx, fontFamily: fonts.body, padding: 0 }}
            />
            {searching && (
              <Pressable testID="inbox-search-clear" onPress={() => setQuery('')} hitSlop={8}>
                <Text style={{ color: colors.t3, fontSize: 15 }}>✕</Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* WhatsApp offline banner */}
        {waOffline && (
          <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
            <Pressable
              onPress={goWhatsApp}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.xl, backgroundColor: 'rgba(229,143,130,0.12)', borderWidth: 1, borderColor: 'rgba(229,143,130,0.32)' }}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger }} />
              <Text style={{ flex: 1, fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.danger }}>{L.inbox_offline}</Text>
              <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, color: colors.danger }}>{L.wa_reconnect} ›</Text>
            </Pressable>
          </View>
        )}

        {tenant && <KillSwitchCard client={client} tenant={tenant} autoCount={conversations.filter((c) => c.ai_status === 'auto').length} />}

        {/* Needs-you summary banner */}
        {!searching && needsCount > 0 && filter !== 'needs' && (
          <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
            <Pressable
              testID="inbox-needs-banner"
              onPress={() => setFilter('needs')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.xl, backgroundColor: colors.amberDim, borderWidth: 1, borderColor: 'rgba(226,192,138,0.32)' }}
            >
              <View style={{ width: 34, height: 34, borderRadius: radius.md, backgroundColor: 'rgba(226,192,138,0.14)', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.serifSemibold, fontSize: 16, color: colors.amber }}>{needsCount}</Text>
              </View>
              <Text style={{ flex: 1, fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.amber }}>
                {L.needs_summary.replace('{n}', String(needsCount))}
              </Text>
              <Text style={{ fontSize: 17, color: colors.amber }}>›</Text>
            </Pressable>
          </View>
        )}

        {/* Filter chips */}
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 18, paddingBottom: 14 }}>
          <FilterChip label={L.f_all} active={filter === 'all'} onPress={() => setFilter('all')} />
          <FilterChip label={L.f_unread} active={filter === 'unread'} onPress={() => setFilter('unread')} />
          {needsCount > 0 && <FilterChip label={L.f_needs} active={filter === 'needs'} onPress={() => setFilter('needs')} />}
        </View>

        {/* Conversation list */}
        {isLoading ? (
          <View style={{ paddingVertical: 48, alignItems: 'center' }}>
            <ActivityIndicator color={colors.sage} />
          </View>
        ) : isError ? (
          <Pressable onPress={() => void refetch()} style={{ paddingVertical: 40, alignItems: 'center' }}>
            <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load conversations. Tap to retry.</Text>
          </Pressable>
        ) : visible.length === 0 ? (
          <View style={{ paddingVertical: 40, alignItems: 'center' }}>
            <Text style={{ color: colors.t3, fontFamily: fonts.body }}>
              {searching ? L.search_none : isRefetching ? 'Refreshing…' : 'No conversations yet.'}
            </Text>
          </View>
        ) : (
          visible.map((item) => (
            <ConversationRow
              key={item.conversation_id}
              item={item}
              onPress={() => navigation.navigate('Conversation', { conversationId: item.conversation_id, customerName: item.customer_name ?? 'Unknown' })}
            />
          ))
        )}
      </ScrollView>
    </View>
  );
}

function KillSwitchCard({ client, tenant, autoCount }: { client: ReturnType<typeof useApiClient>; tenant: TenantSettings; autoCount: number }) {
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const paused = tenant.ai_globally_paused;
  const on = !paused;
  const accent = on ? colors.sage : colors.amber;

  async function toggle() {
    setSubmitting(true);
    try {
      await updateTenantSettings(client, { ai_globally_paused: !paused });
      void queryClient.invalidateQueries({ queryKey: ['tenant'] });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
      <Pressable
        testID="global-ai-kill-switch"
        onPress={() => void toggle()}
        disabled={submitting}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 14, paddingHorizontal: 15, borderRadius: radius.xxl, backgroundColor: on ? colors.sageDim : colors.amberDim, borderWidth: 1, borderColor: on ? 'rgba(168,198,160,0.32)' : 'rgba(226,192,138,0.32)' }}
      >
        <View style={{ width: 38, height: 38, borderRadius: radius.lg, backgroundColor: on ? 'rgba(168,198,160,0.14)' : 'rgba(226,192,138,0.14)', alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 15, height: 15, borderRadius: 5, borderWidth: 2, borderColor: accent }} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14.5, fontFamily: fonts.bodyBold, color: accent }}>{on ? L.ai_active : L.ai_paused}</Text>
          <Text style={{ fontSize: 12.5, color: colors.t2, marginTop: 1, fontFamily: fonts.body }}>
            {on ? L.autoreply.replace('{n}', String(autoCount)) : L.paused_sub}
          </Text>
        </View>
        <View style={{ width: 46, height: 27, borderRadius: radius.xl, backgroundColor: on ? colors.sage : colors.s3, padding: 2.5, flexDirection: 'row', justifyContent: on ? 'flex-end' : 'flex-start' }}>
          <View style={{ width: 22, height: 22, borderRadius: radius.round, backgroundColor: colors.white }} />
        </View>
      </Pressable>
    </View>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{ paddingVertical: 8, paddingHorizontal: 15, borderRadius: radius.lg, backgroundColor: active ? colors.tx : colors.s1, borderWidth: 1, borderColor: active ? colors.tx : colors.line2 }}
    >
      <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: active ? colors.bg : colors.t2 }}>{label}</Text>
    </Pressable>
  );
}

function ConversationRow({ item, onPress }: { item: ConversationSummary; onPress: () => void }) {
  const name = item.customer_name ?? 'Unknown';
  const tint = tintFor(name);
  const unread = item.unread_count > 0;
  return (
    <Pressable
      onPress={onPress}
      testID={`conversation-${item.conversation_id}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 13, paddingRight: 20, paddingLeft: 18, borderLeftWidth: 3, borderLeftColor: 'transparent' }}
    >
      <View>
        <View style={{ width: 47, height: 47, borderRadius: radius.round, backgroundColor: tint.dim, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 16, fontFamily: fonts.serifSemibold, color: tint.hue }}>{initialsFor(name)}</Text>
        </View>
        <View testID={`ai-status-${item.ai_status}`} style={{ position: 'absolute', right: -1, bottom: -1, width: 14, height: 14, borderRadius: 7, backgroundColor: AI_STATUS_COLOR[item.ai_status], borderWidth: 2.5, borderColor: colors.s0 }} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 15.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {/* WhatsApp channel badge (all conversations are WhatsApp today) */}
            <View style={{ width: 16, height: 16, borderRadius: 5, backgroundColor: colors.sageDim, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 8, height: 7, borderWidth: 1.4, borderColor: colors.sage, borderRadius: 3, borderBottomLeftRadius: 1 }} />
            </View>
            <Text style={{ fontSize: 12, color: unread ? colors.tx : colors.t3, fontFamily: unread ? fonts.bodyBold : fonts.bodyMedium }}>
              {formatTime(item.last_message_at)}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>{item.last_message_preview ?? ''}</Text>
          {item.ai_status === 'paused' && (
            <View style={{ backgroundColor: colors.amberDim, paddingVertical: 3, paddingHorizontal: 7, borderRadius: radius.sm }}>
              <Text style={{ fontSize: 10.5, fontFamily: fonts.bodyBold, letterSpacing: 0.4, textTransform: 'uppercase', color: colors.amber }}>{L.needs_approval}</Text>
            </View>
          )}
          {unread && (
            <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: colors.sage, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: colors.bg, fontSize: 11.5, fontFamily: fonts.bodyBold }}>{item.unread_count}</Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

function formatTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
