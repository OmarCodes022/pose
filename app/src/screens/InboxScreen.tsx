import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchConversations, type AiStatus, type ConversationSummary } from '../api/conversations';
import { fetchTenantSettings, updateTenantSettings } from '../api/tenant';
import { fetchWaSessionStatus } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { AiPill } from '../components/AiPill';
import { ApprovalBanner } from '../components/ApprovalBanner';
import { Avatar } from '../components/Avatar';
import { Badge } from '../components/Badge';
import { Fab } from '../components/Fab';
import { MessageGlyph, SearchGlyph, WhatsAppGlyph } from '../components/Glyphs';
import type { InboxStackParamList, RootTabParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// Inbox, ported 1:1 from the posé prototype (isInbox screen): eyebrow +
// serif title with a compact AI pill and settings avatar, a search
// field, an optional WhatsApp-offline banner, an amber "awaiting your
// approval" banner, All/Unread filter chips, the conversation list with
// tinted initial avatars + AI-status dots + per-row channel/approve/unread
// badges, and a sage compose FAB. All copy is the design's English
// strings; all data is the real API (conversations, tenant, wa-session).

// Design copy (L.* English). i18n is a separate concern; the app renders
// English, matching the prototype's default locale.
const L = {
  inbox: 'Inbox',
  inbox_offline: 'WhatsApp disconnected — your AI is offline',
  wa_reconnect: 'Reconnect',
  ai_on: 'AI on',
  ai_paused: 'AI paused',
  paused_sub: 'You are answering every chat yourself',
  ai_resume: 'Resume',
  needs_summary: '{n} awaiting your approval',
  approve: 'Approve',
  search_ph: 'Search conversations',
  search_none: 'No matches',
  f_all: 'All',
  f_unread: 'Unread',
  f_needs: 'Needs you',
  search_ph: 'Search conversations',
  search_none: 'No matches',
  needs_summary: '{n} awaiting your approval',
  needs_approval: 'Approve',
} as const;

const AI_STATUS_COLOR: Record<AiStatus, string> = {
  auto: colors.sage,
  paused: colors.amber,
  manual: colors.blue,
};

// The app has no dedicated "awaiting your approval" field. A conversation
// whose AI is paused is the closest signal: the AI has stepped back and
// the owner's action is pending. See DESIGN_TODO_inbox.md.
const needsYou = (c: ConversationSummary) => c.ai_status === 'paused';

type InboxNav = NativeStackNavigationProp<InboxStackParamList, 'InboxList'>;
type Filter = 'all' | 'unread' | 'needs';

export function InboxScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<InboxNav>();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [toggling, setToggling] = useState(false);

  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => fetchConversations(client),
  });
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  const { data: wa } = useQuery({ queryKey: ['wa-session'], queryFn: () => fetchWaSessionStatus(client) });

  const waOffline = wa?.status === 'disconnected' || wa?.status === 'banned';
  const aiOn = tenant ? !tenant.ai_globally_paused : true;
  const conversations = data ?? [];
  const needsCount = conversations.filter(needsYou).length;

  const q = query.trim().toLowerCase();
  const searching = q.length > 0;
  const visible = conversations.filter((c) => {
    if (filter === 'unread' && c.unread_count === 0) return false;
    if (filter === 'needs' && !needsYou(c)) return false;
    if (q) {
      const name = (c.customer_name ?? '').toLowerCase();
      const preview = (c.last_message_preview ?? '').toLowerCase();
      if (!name.includes(q) && !preview.includes(q)) return false;
    }
    return true;
  });

  async function toggleAi() {
    if (!tenant) return;
    setToggling(true);
    try {
      await updateTenantSettings(client, { ai_globally_paused: aiOn });
      void queryClient.invalidateQueries({ queryKey: ['tenant'] });
    } finally {
      setToggling(false);
    }
  }

  const tabNav = navigation.getParent<BottomTabNavigationProp<RootTabParamList>>();
  const goSettings = () => tabNav?.navigate('Settings');
  // initial: false puts SettingsHome underneath WhatsAppStatus in the
  // Settings stack, so the WhatsApp screen's back button returns to the
  // Settings list. Without it, WhatsAppStatus becomes the stack's root and
  // Back falls through to the previous tab (the "can't get back to
  // Settings after linking" bug).
  const goWhatsApp = () => tabNav?.navigate('Settings', { screen: 'WhatsAppStatus', initial: false });
  // The new-conversation screen's backend lives on a separate branch;
  // wire the FAB up when it lands. See DESIGN_TODO_inbox.md.
  const goNewChat = () => {};

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: 14 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.sage} />}
      >
        {/* Header */}
        <View style={{ paddingHorizontal: 22, paddingBottom: 12, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 1.76, textTransform: 'uppercase', color: colors.t3 }}>
              {tenant?.business_name ?? ' '}
            </Text>
            <Text style={{ fontFamily: fonts.serifMedium, fontSize: 31, letterSpacing: 0.2, marginTop: 3, color: colors.tx }}>{L.inbox}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 2 }}>
            <AiPill
              testID="global-ai-kill-switch"
              on={aiOn}
              label={aiOn ? L.ai_on : L.ai_paused}
              onPress={() => void toggleAi()}
              disabled={toggling || !tenant}
            />
            <Pressable
              onPress={goSettings}
              accessibilityLabel="Settings"
              style={{ width: 42, height: 42, borderRadius: radius.round, backgroundColor: colors.clayDim, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ fontFamily: fonts.serifMedium, fontSize: 18, color: colors.clay }}>
                {(tenant?.owner_name ?? tenant?.business_name ?? 'L').trim().charAt(0).toUpperCase()}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Search field */}
        <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 13, paddingVertical: 10, paddingHorizontal: 13 }}>
            <SearchGlyph />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={L.search_ph}
              placeholderTextColor={colors.t3}
              style={{ flex: 1, minWidth: 0, fontSize: 14, fontFamily: fonts.body, color: colors.tx, padding: 0 }}
            />
            {searching && (
              <Pressable onPress={() => setQuery('')} accessibilityLabel="Clear search" hitSlop={8}>
                <Text style={{ color: colors.t3, fontSize: 15, fontFamily: fonts.body }}>✕</Text>
              </Pressable>
            )}
          </View>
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

        {/* AI-paused notice (replaces the old full-width kill-switch card) */}
        {!searching && !aiOn && (
          <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
            <Pressable
              testID="ai-paused-notice"
              onPress={() => void toggleAi()}
              disabled={toggling}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 14, borderRadius: radius.xl, backgroundColor: colors.amberDim, borderWidth: 1, borderColor: 'rgba(226,192,138,0.32)' }}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.amber }} />
              <Text style={{ flex: 1, fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.amber }}>{L.paused_sub}</Text>
              <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, color: colors.amber }}>{L.ai_resume} ›</Text>
            </Pressable>
          </View>
        )}

        {/* Awaiting-your-approval banner */}
        {!searching && needsCount > 0 && (
          <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
            <ApprovalBanner
              testID="approval-banner"
              count={needsCount}
              label={L.needs_summary.replace('{n}', String(needsCount))}
              active={filter === 'needs'}
              onPress={() => setFilter((f) => (f === 'needs' ? 'all' : 'needs'))}
            />
          </View>
        )}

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
        {!searching && (
          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 18, paddingBottom: 14 }}>
            <FilterChip label={L.f_all} active={filter === 'all'} onPress={() => setFilter('all')} />
            <FilterChip label={L.f_unread} active={filter === 'unread'} onPress={() => setFilter('unread')} />
          </View>
        )}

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

      <Fab
        onPress={goNewChat}
        accessibilityLabel="New conversation"
        testID="inbox-new-chat"
        style={{ position: 'absolute', right: 18, bottom: 16 }}
      >
        <MessageGlyph />
      </Fab>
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
  const unread = item.unread_count > 0;
  const needs = needsYou(item);
  return (
    <Pressable
      onPress={onPress}
      testID={`conversation-${item.conversation_id}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 13, paddingRight: 20, paddingLeft: 18, borderLeftWidth: 3, borderLeftColor: needs ? colors.amber : 'transparent' }}
    >
      <Avatar name={name} statusColor={AI_STATUS_COLOR[item.ai_status]} testID={`ai-status-${item.ai_status}`} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 15.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {/* All conversations are WhatsApp today. */}
            <WhatsAppGlyph />
            <Text style={{ fontSize: 12, color: unread ? colors.tx : colors.t3, fontFamily: unread ? fonts.bodyBold : fonts.bodyMedium }}>
              {formatTime(item.last_message_at)}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>{item.last_message_preview ?? ''}</Text>
          {needs && (
            <View style={{ paddingVertical: 3, paddingHorizontal: 7, borderRadius: 7, backgroundColor: colors.amberDim }}>
              <Text style={{ fontSize: 10.5, fontFamily: fonts.bodyBold, letterSpacing: 0.42, textTransform: 'uppercase', color: colors.amber }}>{L.approve}</Text>
            </View>
          )}
          {unread && <Badge label={item.unread_count} />}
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
