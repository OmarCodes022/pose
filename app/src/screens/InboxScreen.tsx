import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  fetchConversations,
  useConversationFlagsMutation,
  type ConversationFlagsPatch,
  type ConversationSummary,
} from '../api/conversations';
import { fetchServices } from '../api/services';
import { fetchTenantSettings, updateTenantSettings } from '../api/tenant';
import { fetchWaSessionStatus } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { AiPill, type AiPillState } from '../components/AiPill';
import { Entrance, PulseDot, usePressScale } from '../components/anim';
import { ApprovalBanner } from '../components/ApprovalBanner';
import { ConversationRow } from '../components/ConversationRow';
import { Fab } from '../components/Fab';
import { MessageGlyph, SearchGlyph } from '../components/Glyphs';
import { ArchiveGlyph, MarkGlyph, MuteGlyph, PinGlyph } from '../components/InboxGlyphs';
import { SwipeActionsRow, type SwipeAction } from '../components/SwipeActionsRow';
import { Toast } from '../components/Toast';
import type { InboxStackParamList, RootTabParamList } from '../navigation/types';
import { colors, em, fonts, radius } from '../theme';

// Inbox, ported 1:1 from the posé prototype (isInbox screen): eyebrow +
// serif title with the three-state AI pill and settings avatar, a search
// field, the WhatsApp-offline and blocked-AI banners, the amber paused
// notice, the "awaiting your approval" card, All/Unread/Archived filter
// chips, the conversation list with snap-scroll swipe actions
// (Pin/Mute/Unread/Archive), an undo toast, and a sage compose FAB. All
// copy is the design's English strings; all data is the real API
// (conversations, tenant, wa-session, services).

// Design copy (L.* English, verbatim). i18n is a separate concern; the app
// renders English, matching the prototype's default locale.
const L = {
  inbox: 'Inbox',
  inbox_offline: 'WhatsApp disconnected — your AI is offline',
  wa_reconnect: 'Reconnect',
  ai_on: 'AI on',
  ai_paused: 'AI paused',
  ai_unavail: 'AI unavailable',
  ai_blocked_cta: 'Finish setup',
  ai_blocked_svc: 'AI off — no services yet',
  ai_blocked_addr: 'AI off — no address yet',
  ai_blocked_both: 'AI off — setup unfinished',
  ai_blocked_why:
    'Your AI needs at least one service and your address before it can reply. Without them it would quote prices it does not have, or send clients nowhere.',
  paused_sub: 'You are answering every chat yourself',
  ai_resume: 'Resume',
  needs_summary: '{n} awaiting your approval',
  search_ph: 'Search conversations',
  search_none: 'No matches',
  f_all: 'All',
  f_unread: 'Unread',
  archived: 'Archived',
  pin: 'Pin',
  unpin: 'Unpin',
  mute: 'Mute',
  unmute: 'Unmute',
  mark_unread: 'Unread',
  mark_read: 'Read',
  archive: 'Archive',
  unarchive: 'Unarchive',
  toast_archived: 'Conversation archived',
  undo: 'Undo',
} as const;

// The explicit approval flag is being added by the parallel backend work;
// until it arrives, a paused AI is the closest signal that the owner's
// action is pending.
const needsApproval = (c: ConversationSummary) => c.needs_approval ?? c.ai_status === 'paused';

type InboxNav = NativeStackNavigationProp<InboxStackParamList, 'InboxList'>;
type Filter = 'all' | 'unread' | 'needs' | 'archived';

export function InboxScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<InboxNav>();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [toggling, setToggling] = useState(false);
  // Mark-read/unread overrides, exactly the prototype's `unreadMark` map:
  // undefined = no override (fall back to the derived unread), boolean =
  // the user's explicit choice. Read via `!== undefined`, never with `||` -
  // a plain OR makes mark-as-read impossible on a row with real unreads
  // (the bug the README's State-model section calls out).
  const [unreadMark, setUnreadMark] = useState<Record<string, boolean | undefined>>({});
  const [toast, setToast] = useState<{ msg: string; undo: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => fetchConversations(client),
    // Auto-refresh the list so new conversations, incoming messages, and unread
    // counts appear without a manual pull. Also refetch when the app/screen
    // regains focus.
    refetchInterval: 12000,
    refetchOnWindowFocus: true,
  });
  const { data: tenant } = useQuery({
    queryKey: ['tenant'],
    queryFn: () => fetchTenantSettings(client),
    refetchOnWindowFocus: true,
  });
  const { data: wa } = useQuery({
    queryKey: ['wa-session'],
    queryFn: () => fetchWaSessionStatus(client),
    refetchInterval: 20000,
    refetchOnWindowFocus: true,
  });
  // Active services gate half of the blocked-AI state; the inbox only needs
  // to know whether any exist.
  const { data: services } = useQuery({
    queryKey: ['services'],
    queryFn: () => fetchServices(client),
    refetchOnWindowFocus: true,
  });

  const flags = useConversationFlagsMutation();
  const setFlag = (conversationId: string, patch: ConversationFlagsPatch, onError?: () => void) =>
    flags.mutate({ conversationId, patch }, onError ? { onError } : undefined);

  const waOffline = wa?.status === 'disconnected' || wa?.status === 'banned';
  // The blocked-AI gate (README): without at least one service or without an
  // address the AI is completely unavailable. Still-loading data (undefined)
  // never blocks.
  const noServices = services !== undefined && services.length === 0;
  const noAddress = tenant !== undefined && !(tenant.business_address ?? '').trim();
  const aiBlocked = noServices || noAddress;
  const aiPausedFlag = tenant?.ai_globally_paused === true;
  const aiOn = !aiPausedFlag && !aiBlocked;
  const pillState: AiPillState = aiBlocked ? 'unavailable' : aiPausedFlag ? 'paused' : 'on';

  const conversations = data ?? [];
  // When blocked, needsYou goes quiet everywhere: card, count, APPROVE tags.
  const needsCount = aiBlocked ? 0 : conversations.filter(needsApproval).length;
  const archivedCount = conversations.filter((c) => c.archived === true).length;

  const q = query.trim().toLowerCase();
  const searching = q.length > 0;
  const unreadOn = (c: ConversationSummary) => {
    const override = unreadMark[c.conversation_id];
    return override !== undefined ? override : c.unread_count > 0 || c.unread_marked === true;
  };

  // The prototype's list pipeline: filter, then query, then pinned-first.
  let visible = conversations;
  if (filter === 'archived') visible = visible.filter((c) => c.archived === true);
  else if (filter === 'needs') visible = visible.filter((c) => !aiBlocked && needsApproval(c) && c.archived !== true);
  else if (filter === 'unread') visible = visible.filter((c) => c.unread_count > 0 && c.archived !== true);
  else visible = visible.filter((c) => c.archived !== true);
  if (q) {
    visible = visible.filter((c) => {
      const name = (c.customer_name ?? '').toLowerCase();
      const preview = (c.last_message_preview ?? '').toLowerCase();
      return name.includes(q) || preview.includes(q);
    });
  }
  if (filter !== 'archived') {
    visible = [...visible].sort((a, b) => (a.pinned === true ? 0 : 1) - (b.pinned === true ? 0 : 1));
  }

  async function toggleAi() {
    if (!tenant) return;
    setToggling(true);
    try {
      await updateTenantSettings(client, { ai_globally_paused: !aiPausedFlag });
      void queryClient.invalidateQueries({ queryKey: ['tenant'] });
    } finally {
      setToggling(false);
    }
  }

  function showToast(msg: string, undo: () => void) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, undo });
    // The prototype auto-dismisses after 4200 ms.
    toastTimer.current = setTimeout(() => setToast(null), 4200);
  }

  function toggleMark(id: string, current: boolean) {
    const prev = unreadMark[id];
    const next = !current;
    setUnreadMark((m) => ({ ...m, [id]: next }));
    setFlag(id, { unread_marked: next }, () => setUnreadMark((m) => ({ ...m, [id]: prev })));
  }

  function toggleArchive(item: ConversationSummary) {
    const id = item.conversation_id;
    const wasArchived = item.archived === true;
    setFlag(id, { archived: !wasArchived }, () => setToast(null));
    if (!wasArchived) {
      showToast(L.toast_archived, () => {
        setFlag(id, { archived: false });
        setToast(null);
      });
    }
  }

  const tabNav = navigation.getParent<BottomTabNavigationProp<RootTabParamList>>();
  const goSettings = () => tabNav?.navigate('Settings');
  // initial: false puts SettingsHome underneath the pushed screen in the
  // Settings stack, so its back button returns to the Settings list.
  const goWhatsApp = () => tabNav?.navigate('Settings', { screen: 'WhatsAppStatus', initial: false });
  // While blocked, the pill and banner route to whichever setup screen is
  // missing (services first, like the prototype) instead of toggling.
  const goBlockedSetup = () => tabNav?.navigate('Settings', { screen: noServices ? 'Services' : 'Address', initial: false });
  const goNewChat = () => navigation.navigate('NewChat');

  function rowActions(item: ConversationSummary, pinned: boolean, muted: boolean, isUnread: boolean): SwipeAction[] {
    const id = item.conversation_id;
    return [
      {
        key: 'pin',
        label: pinned ? L.unpin : L.pin,
        color: colors.blue,
        bg: colors.blueDim,
        width: 70,
        icon: <PinGlyph size={12} stroke={2} color={colors.blue} />,
        testID: `swipe-pin-${id}`,
        onPress: () => setFlag(id, { pinned: !pinned }),
      },
      {
        key: 'mute',
        label: muted ? L.unmute : L.mute,
        color: colors.amber,
        bg: colors.amberDim,
        width: 70,
        icon: <MuteGlyph size={14} stroke={2} slashWidth={17} slashTop={5.5} color={colors.amber} />,
        testID: `swipe-mute-${id}`,
        onPress: () => setFlag(id, { muted: !muted }),
      },
      {
        key: 'mark',
        label: isUnread ? L.mark_read : L.mark_unread,
        color: colors.sage,
        bg: colors.sageDim,
        width: 70,
        icon: <MarkGlyph color={colors.sage} />,
        testID: `swipe-mark-${id}`,
        onPress: () => toggleMark(id, isUnread),
      },
      {
        key: 'archive',
        label: item.archived === true ? L.unarchive : L.archive,
        color: colors.clay,
        bg: colors.clayDim,
        width: 74,
        icon: <ArchiveGlyph color={colors.clay} />,
        testID: `swipe-archive-${id}`,
        onPress: () => toggleArchive(item),
      },
    ];
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: 14 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={colors.sage} />}
      >
        {/* Header */}
        <Entrance delay={0} style={{ paddingHorizontal: 22, paddingBottom: 12, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: em(11, 0.16), textTransform: 'uppercase', color: colors.t3 }}>
              {tenant?.business_name ?? ' '}
            </Text>
            <Text style={{ fontFamily: fonts.serifMedium, fontSize: 31, letterSpacing: 0.2, marginTop: 3, color: colors.tx }}>{L.inbox}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 2 }}>
            <AiPill
              testID="global-ai-kill-switch"
              state={pillState}
              label={aiBlocked ? L.ai_unavail : aiOn ? L.ai_on : L.ai_paused}
              onPress={() => (aiBlocked ? goBlockedSetup() : void toggleAi())}
              disabled={aiBlocked ? false : toggling || !tenant}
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
        </Entrance>

        {/* Search field */}
        <Entrance delay={35} style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.cardSm, paddingVertical: 10, paddingHorizontal: 13 }}>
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
        </Entrance>

        {/* WhatsApp offline banner */}
        {waOffline && (
          <Entrance delay={60} style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
            <Pressable
              onPress={goWhatsApp}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.card, backgroundColor: colors.dangerDim, borderWidth: 1, borderColor: colors.dangerBorder }}
            >
              <PulseDot size={8} color={colors.danger} duration={1600} />
              <Text style={{ flex: 1, fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.danger }}>{L.inbox_offline}</Text>
              <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, color: colors.danger }}>{L.wa_reconnect} ›</Text>
            </Pressable>
          </Entrance>
        )}

        {/* Blocked-AI banner: names the specific gap and its consequence. */}
        {aiBlocked && (
          <Entrance delay={60} style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
            <Pressable
              testID="ai-blocked-banner"
              onPress={goBlockedSetup}
              style={{ gap: 7, paddingVertical: 13, paddingHorizontal: 14, borderRadius: radius.card, backgroundColor: colors.dangerDim, borderWidth: 1, borderColor: colors.dangerBorder }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <PulseDot size={8} color={colors.danger} duration={1600} />
                <Text style={{ flex: 1, fontSize: 12.5, fontFamily: fonts.bodyBold, color: colors.danger }}>
                  {noServices && noAddress ? L.ai_blocked_both : noServices ? L.ai_blocked_svc : L.ai_blocked_addr}
                </Text>
                <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, color: colors.danger }}>{L.ai_blocked_cta} ›</Text>
              </View>
              <Text style={{ fontSize: 12, fontFamily: fonts.body, color: colors.t2, lineHeight: 12 * 1.45 }}>{L.ai_blocked_why}</Text>
            </Pressable>
          </Entrance>
        )}

        {/* AI-paused notice: only for a manual pause, never while blocked. */}
        {!searching && aiPausedFlag && !aiBlocked && (
          <Entrance delay={60} style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
            <Pressable
              testID="ai-paused-notice"
              onPress={() => void toggleAi()}
              disabled={toggling}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 14, borderRadius: radius.card, backgroundColor: colors.amberDim, borderWidth: 1, borderColor: 'rgba(226,192,138,0.32)' }}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.amber }} />
              <Text style={{ flex: 1, fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.amber }}>{L.paused_sub}</Text>
              <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, color: colors.amber }}>{L.ai_resume} ›</Text>
            </Pressable>
          </Entrance>
        )}

        {/* Awaiting-your-approval card */}
        {!searching && needsCount > 0 && (
          <Entrance delay={75} style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
            <ApprovalBanner
              testID="approval-banner"
              count={needsCount}
              label={L.needs_summary.replace('{n}', String(needsCount))}
              active={filter === 'needs'}
              onPress={() => setFilter((f) => (f === 'needs' ? 'all' : 'needs'))}
            />
          </Entrance>
        )}

        {/* Filter chips (Archived only exists while something is archived) */}
        {!searching && (
          <Entrance delay={90} style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 18, paddingBottom: 14 }}>
            <FilterChip label={L.f_all} active={filter === 'all'} onPress={() => setFilter('all')} />
            <FilterChip label={L.f_unread} active={filter === 'unread'} onPress={() => setFilter('unread')} />
            {archivedCount > 0 && (
              <FilterChip
                label={`${L.archived} · ${archivedCount}`}
                active={filter === 'archived'}
                onPress={() => setFilter('archived')}
              />
            )}
          </Entrance>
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
          searching ? (
            <Text style={{ paddingVertical: 38, paddingHorizontal: 24, textAlign: 'center', color: colors.t3, fontFamily: fonts.body, fontSize: 13.5 }}>
              {L.search_none}
            </Text>
          ) : filter === 'all' ? (
            <View style={{ paddingVertical: 40, alignItems: 'center' }}>
              <Text style={{ color: colors.t3, fontFamily: fonts.body }}>{isRefetching ? 'Refreshing…' : 'No conversations yet.'}</Text>
            </View>
          ) : null
        ) : (
          visible.map((item, index) => {
            const id = item.conversation_id;
            const pinned = item.pinned === true;
            const muted = item.muted === true;
            const isUnread = unreadOn(item);
            const needs = !aiBlocked && needsApproval(item);
            return (
              <Entrance key={id} delay={110 + Math.min(index, 10) * 40} distance={10}>
                <SwipeActionsRow testID={`swipe-row-${id}`} actions={rowActions(item, pinned, muted, isUnread)}>
                  <ConversationRow
                    item={item}
                    aiStatus={aiBlocked ? 'manual' : item.ai_status}
                    unreadOn={isUnread}
                    pinned={pinned}
                    muted={muted}
                    needsYou={needs}
                    onPress={() =>
                      navigation.navigate('Conversation', { conversationId: id, customerName: item.customer_name ?? 'Unknown' })
                    }
                  />
                </SwipeActionsRow>
              </Entrance>
            );
          })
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

      {toast && <Toast testID="inbox-toast" msg={toast.msg} undoLabel={L.undo} onUndo={toast.undo} bottom={20} />}
    </View>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const press = usePressScale({ scale: 0.95 });
  return (
    <Pressable onPress={onPress} onPressIn={press.onPressIn} onPressOut={press.onPressOut}>
      <Animated.View
        style={[
          { paddingVertical: 8, paddingHorizontal: 15, borderRadius: radius.chip, backgroundColor: active ? colors.tx : colors.s1, borderWidth: 1, borderColor: active ? colors.tx : colors.line2 },
          press.style,
        ]}
      >
        <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: active ? colors.bg : colors.t2 }}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}
