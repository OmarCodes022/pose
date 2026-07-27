import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAudioPlayer } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { Fragment, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, KeyboardAvoidingView, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, Platform, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ApiClient } from '../api/client';
import { fetchConversationDetail, type ConversationDetail, type ConversationMessage } from '../api/conversationDetail';
import type { ConversationSummary } from '../api/conversations';
import { markConversationRead } from '../api/read';
import { fetchTenantSettings } from '../api/tenant';
import { requestMediaUploadUrl, uploadMediaFile } from '../api/media';
import { resumeConversation, sendManualImageMessage, sendManualMessage, takeoverConversation } from '../api/takeover';
import { useApiClient } from '../api/useApiClient';
import { FadeSlideIn, PressableScale, PulseView, Ring } from '../components/anim';
import { ApprovalCard } from '../components/ApprovalCard';
import { Avatar } from '../components/Avatar';
import { FlowProgress } from '../components/FlowProgress';
import { EditMessageSheet, ForwardSheet, MessageActionsSheet } from '../components/MessageActionsSheet';
import type { InboxStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// Conversation, ported from the posé prototype (isConversation): a
// sticky header with tinted avatar + search/menu controls, the flow chip
// strip, the AI-status bar with takeover/resume, message bubbles tinted by
// author with timestamps + delivery ticks, the inline draft-approval card,
// and the composer. SPEC.md 10.2. All takeover/send/edit/delete/media
// logic is preserved.

const L = {
  channel: 'WhatsApp',
  search_ph: 'Search in chat',
  search_none: 'No matches',
  type_ph: 'Message… (typing takes over)',
  ai_typing: 'writing a reply…',
} as const;

// Weekday names for the date-divider pills (design: m.dayLabel).
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

// A message's calendar day, as a label relative to today: Today / Yesterday
// / weekday / DD-MM. Drives the centered date dividers between day groups.
// Whether the soft keyboard is currently up. The lift itself is done by a
// KeyboardAvoidingView (reliable under Expo SDK 57 edge-to-edge, where
// adjustResize no longer moves content); this only lets the composer drop its
// nav-bar bottom padding while the keyboard covers that area.
function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvt, () => setVisible(true));
    const hide = Keyboard.addListener(hideEvt, () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return visible;
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(today) - startOf(d)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) return WEEKDAYS[d.getDay()];
  return `${d.getDate().toString().padStart(2, '0')}-${(d.getMonth() + 1).toString().padStart(2, '0')}`;
}

// Author -> bubble treatment. Customer bubbles sit left on --s1; the two
// "our side" authors sit right, tinted sage (the AI) or clay (you), each
// with a small uppercase label above the bubble.
const BUBBLE: Record<ConversationMessage['author'], { align: 'flex-start' | 'flex-end'; bg: string; border: string; label: string | null; labelColor: string }> = {
  customer: { align: 'flex-start', bg: colors.s1, border: colors.line, label: null, labelColor: colors.t3 },
  agent: { align: 'flex-end', bg: colors.sageDim, border: 'rgba(168,198,160,0.32)', label: 'posé AI', labelColor: colors.sage },
  provider: { align: 'flex-end', bg: colors.clayDim, border: 'rgba(221,165,136,0.32)', label: 'You', labelColor: colors.clay },
};

// Status bar: accent hue + tinted background + label per AI status.
const AI_STATUS: Record<ConversationDetail['ai_status'], { label: string; accent: string; dim: string }> = {
  auto: { label: 'AI is replying', accent: colors.sage, dim: colors.sageDim },
  paused: { label: 'AI paused · awaiting your approval', accent: colors.amber, dim: colors.amberDim },
  manual: { label: "You've taken over", accent: colors.blue, dim: colors.blueDim },
};

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

// A run of messages ends (and its time footer shows) when the next message is
// from a different author or arrives more than this long after. WhatsApp uses a
// similar ~5-minute grouping window.
const RUN_GAP_MS = 5 * 60 * 1000;

// The very first unread message, WhatsApp-style: the unread ones are the last
// `unreadCount` inbound (customer) messages, so the oldest of those is where the
// "unread messages" divider sits. Returns null when nothing is unread.
function firstUnreadMessageId(messages: ConversationMessage[], unreadCount: number): string | null {
  if (unreadCount <= 0) return null;
  const inbound = messages.filter((m) => m.author === 'customer');
  if (inbound.length === 0) return null;
  const first = inbound[Math.max(0, inbound.length - unreadCount)];
  return first?.message_id ?? null;
}

// A one-line summary of a message, used by the reply-quote preview (composer)
// and the inline quoted snippet on a bubble.
function messagePreview(m: ConversationMessage): string {
  if (m.deleted_at) return 'Message deleted';
  switch (m.kind) {
    case 'image':
      return m.content || 'Photo';
    case 'audio':
      return 'Voice note';
    case 'document':
      return m.content || 'Document';
    case 'location':
      return 'Location';
    case 'system':
      return m.content === 'missed_call' ? 'Missed call' : 'System message';
    default:
      return m.content ?? '';
  }
}

// Who a quoted/replied message is from, for the quote label.
function authorLabel(m: ConversationMessage, customerName?: string): string {
  if (m.author === 'customer') return customerName || 'Customer';
  return BUBBLE[m.author].label ?? '';
}

// Per-message delivery ticks from `status`: ✓ sent, ✓✓ delivered, read tinted
// sage, failed flagged. Falls back to the WhatsApp-confirmed heuristic for
// messages predating the status column (status null).
function statusTicks(m: ConversationMessage): { text: string; color: string } {
  switch (m.status) {
    case 'failed':
      return { text: 'Failed', color: colors.danger };
    case 'read':
      return { text: '✓✓', color: colors.sage };
    case 'delivered':
      return { text: '✓✓', color: colors.t3 };
    case 'sent':
      return { text: '✓', color: colors.t3 };
    default:
      return { text: m.wa_message_id ? '✓✓' : '✓', color: colors.t3 };
  }
}

// The reply-quote preview above the composer (design: reply-to). Shows who is
// being quoted and a snippet, with an ✕ to cancel the reply.
function ReplyPreview({ message, onCancel }: { message: ConversationMessage; onCancel: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, borderLeftWidth: 3, borderLeftColor: colors.sage, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 11 }}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.3, color: colors.sage }}>{authorLabel(message)}</Text>
        <Text numberOfLines={1} style={{ fontSize: 13, color: colors.t2, fontFamily: fonts.body }}>{messagePreview(message)}</Text>
      </View>
      <Pressable onPress={onCancel} accessibilityLabel="Cancel reply" hitSlop={8} style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.t3, fontSize: 15 }}>✕</Text>
      </Pressable>
    </View>
  );
}

// The inline quoted snippet shown at the top of a bubble that replies to
// another message (design: WhatsApp-style quote block).
function QuotedSnippet({ message }: { message: ConversationMessage }) {
  return (
    <View style={{ borderLeftWidth: 3, borderLeftColor: colors.sage, backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: 7, paddingVertical: 6, paddingHorizontal: 9, marginBottom: 6, gap: 1 }}>
      <Text style={{ fontSize: 10.5, fontFamily: fonts.bodyBold, color: colors.sage }}>{authorLabel(message)}</Text>
      <Text numberOfLines={1} style={{ fontSize: 12.5, color: colors.t2, fontFamily: fonts.body }}>{messagePreview(message)}</Text>
    </View>
  );
}

// Reaction chips overlaid on the bubble's bottom edge (design: WhatsApp-style
// reaction badges). Identical emoji are grouped with a count.
function ReactionBadges({ reactions, align }: { reactions: ConversationMessage['reactions']; align: 'flex-start' | 'flex-end' }) {
  if (!reactions || reactions.length === 0) return null;
  const counts = new Map<string, number>();
  for (const r of reactions) counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);
  return (
    <View style={{ flexDirection: 'row', gap: 4, alignSelf: align, marginTop: -8, marginBottom: -2, zIndex: 1 }}>
      {[...counts.entries()].map(([emoji, count]) => (
        <View key={emoji} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: colors.s2, borderWidth: 1, borderColor: colors.line2, borderRadius: 11, paddingVertical: 2, paddingHorizontal: 6 }}>
          <Text style={{ fontSize: 12 }}>{emoji}</Text>
          {count > 1 && <Text style={{ fontSize: 10, fontFamily: fonts.bodyBold, color: colors.t3 }}>{count}</Text>}
        </View>
      ))}
    </View>
  );
}

// A missed-call marker (kind:'system', content:'missed_call'), rendered as a
// centered card rather than a chat bubble (design: conversation-01).
function MissedCallCard({ sentAt }: { sentAt: string }) {
  return (
    <FadeSlideIn fade={false} style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: colors.s2, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 13 }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(229,143,130,0.15)', alignItems: 'center', justifyContent: 'center' }}>
        <MissedCallIcon color={colors.danger} />
      </View>
      <View style={{ gap: 1 }}>
        <Text style={{ fontSize: 13, fontFamily: fonts.bodyBold, color: colors.danger }}>Missed call</Text>
        <Text style={{ fontSize: 10.5, color: colors.t3, fontFamily: fonts.body }}>{formatMessageTime(sentAt)}</Text>
      </View>
    </FadeSlideIn>
  );
}

function MissedCallIcon({ color }: { color: string }) {
  // A handset glyph tilted like WhatsApp's missed-call marker.
  return (
    <View style={{ width: 13, height: 13, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 11, height: 11, borderWidth: 2, borderColor: color, borderRadius: radius.round, borderRightColor: 'transparent', borderTopColor: 'transparent', transform: [{ rotate: '135deg' }] }} />
    </View>
  );
}

// A location message (kind:'location', content "lat,lng"): a compact coords
// card that opens the OS maps app (design: location bubble).
function LocationCard({ content }: { content: string | null }) {
  const parts = (content ?? '').split(',');
  const lat = parts[0]?.trim();
  const lng = parts[1]?.trim();
  const valid = !!lat && !!lng && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng));
  const open = () => {
    if (valid) void Linking.openURL(`https://maps.google.com/?q=${lat},${lng}`);
  };
  return (
    <Pressable onPress={open} disabled={!valid} style={{ width: 210, gap: 8 }}>
      <View style={{ height: 84, borderRadius: 11, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 15, height: 15, borderRadius: radius.round, borderWidth: 3, borderColor: colors.sage, backgroundColor: colors.s1 }} />
      </View>
      <View style={{ gap: 1 }}>
        <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>Location</Text>
        <Text style={{ fontSize: 11.5, color: valid ? colors.sage : colors.t3, fontFamily: fonts.body }}>{valid ? `${lat}, ${lng}` : 'Location unavailable'}</Text>
      </View>
    </Pressable>
  );
}

function SearchIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 15, height: 15 }}>
      <View style={{ width: 11, height: 11, borderWidth: 2, borderColor: color, borderRadius: radius.round }} />
      <View style={{ position: 'absolute', right: -1, bottom: -1, width: 6, height: 2, backgroundColor: color, borderRadius: 1, transform: [{ rotate: '45deg' }] }} />
    </View>
  );
}

function DotsIcon({ color }: { color: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 2.5 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: 3.5, height: 3.5, borderRadius: radius.round, backgroundColor: color }} />
      ))}
    </View>
  );
}

export function ConversationScreen() {
  const route = useRoute<RouteProp<InboxStackParamList, 'Conversation'>>();
  const navigation = useNavigation<NativeStackNavigationProp<InboxStackParamList, 'Conversation'>>();
  const insets = useSafeAreaInsets();
  const { conversationId, customerName } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  // The message the actions/edit bottom sheets are open for (design:
  // msgMenu / editOpen). Held at screen level so the sheet overlays the
  // whole conversation, not an individual bubble.
  const [menuFor, setMenuFor] = useState<ConversationMessage | null>(null);
  const [editingFor, setEditingFor] = useState<ConversationMessage | null>(null);
  // The message being forwarded (opens the target picker) and the message
  // being quoted in the composer (design: reply-to preview above the input).
  const [forwardingFor, setForwardingFor] = useState<ConversationMessage | null>(null);
  const [replyingTo, setReplyingTo] = useState<ConversationMessage | null>(null);

  const keyboardVisible = useKeyboardVisible();

  // The unread count is owned by the inbox list; read it once from that query's
  // cache so opening a thread can jump to the first unread message. Captured at
  // mount so marking-read (which clears the badge) doesn't retroactively change
  // where we scrolled to.
  const [initialUnread] = useState(() => {
    const list = queryClient.getQueryData<ConversationSummary[]>(['conversations']);
    return list?.find((c) => c.conversation_id === conversationId)?.unread_count ?? 0;
  });

  // Initial-scroll + follow-on-poll machinery. `scrollRef` drives the ScrollView;
  // `didInitialScroll` guards the one-time open scroll; `unreadDividerY` is the
  // divider's y once laid out; `nearBottom` tracks whether the user is pinned to
  // the latest so new polled messages only auto-follow when they haven't scrolled
  // up. `prevCount` remembers the message count between polls.
  const scrollRef = useRef<ScrollView>(null);
  const didInitialScroll = useRef(false);
  const unreadDividerY = useRef<number | null>(null);
  const nearBottom = useRef(true);
  const prevCount = useRef(0);
  const markedRef = useRef<string | null>(null);

  const queryKey = ['conversation', conversationId];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchConversationDetail(client, conversationId),
    // Poll while the thread is open so incoming messages, reactions others add,
    // and delivery-status (✓/✓✓) changes appear live without a manual refresh.
    refetchInterval: 6000,
    refetchOnWindowFocus: true,
  });
  // The global AI kill switch (Settings / inbox "AI on" pill). When it is on,
  // the AI will not reply on any conversation, so the per-conversation "auto"
  // status must not be shown as actively replying.
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client), refetchOnWindowFocus: true });
  const aiGloballyPaused = tenant?.ai_globally_paused ?? false;
  const customerId = data?.customer_id;
  const messageCount = data?.messages.length ?? 0;

  // Mark the thread read once its data has loaded, then refresh the inbox so its
  // unread badge and "Unread" filter clear immediately (WhatsApp mark-on-open).
  // Guarded per conversationId so re-renders/polls don't re-POST.
  useEffect(() => {
    if (!data) return;
    if (markedRef.current === conversationId) return;
    markedRef.current = conversationId;
    void markConversationRead(client, conversationId)
      .then(() => queryClient.invalidateQueries({ queryKey: ['conversations'] }))
      .catch(() => {
        // A failed mark-read is non-fatal: the next open retries.
      });
  }, [data, conversationId, client, queryClient]);

  // When new messages arrive via the poll, follow them to the bottom only if the
  // user is already near it; if they've scrolled up (e.g. reading history), leave
  // their position untouched. Skips the first data render so the open scroll wins.
  useEffect(() => {
    if (!didInitialScroll.current) {
      prevCount.current = messageCount;
      return;
    }
    if (messageCount > prevCount.current && nearBottom.current) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
    prevCount.current = messageCount;
  }, [messageCount]);

  const header = (
    <ConversationHeader
      customerName={customerName}
      insetsTop={insets.top}
      onBack={() => navigation.goBack()}
      onOpenCustomer={customerId ? () => navigation.navigate('CustomerSheet', { customerId, customerName }) : undefined}
      searchOpen={searchOpen}
      searchQuery={searchQuery}
      onToggleSearch={() => {
        setSearchOpen((v) => !v);
        setSearchQuery('');
      }}
      onSearchChange={setSearchQuery}
    />
  );

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.s0 }}>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.sage} />
        </View>
      </View>
    );
  }

  if (isError || !data) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.s0 }}>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load this conversation.</Text>
        </View>
      </View>
    );
  }

  const invalidate = () => void queryClient.invalidateQueries({ queryKey });

  const q = searchQuery.trim().toLowerCase();
  const visibleMessages = q ? data.messages.filter((m) => (m.content ?? '').toLowerCase().includes(q)) : data.messages;
  // The first unread message (WhatsApp-style divider anchor). Suppressed while
  // searching, where dividers are hidden and the list is a filtered subset.
  const firstUnreadId = searchOpen ? null : firstUnreadMessageId(data.messages, initialUnread);

  // On first content layout, jump to the first unread message (divider at the
  // top of the viewport) if there is one, otherwise to the newest message. The
  // divider may lay out before or after the content-size callback, so both paths
  // perform the scroll, whichever runs first wins via `didInitialScroll`.
  const runInitialScroll = () => {
    if (didInitialScroll.current) return;
    if (firstUnreadId) {
      if (unreadDividerY.current == null) return; // wait for the divider's layout
      scrollRef.current?.scrollTo({ y: Math.max(0, unreadDividerY.current - 8), animated: false });
      nearBottom.current = false;
    } else {
      scrollRef.current?.scrollToEnd({ animated: false });
      nearBottom.current = true;
    }
    didInitialScroll.current = true;
  };
  const onUnreadDividerLayout = (e: LayoutChangeEvent) => {
    unreadDividerY.current = e.nativeEvent.layout.y;
    runInitialScroll();
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    nearBottom.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 80;
  };

  // Reply-quotes reference the quoted message by its WhatsApp id; resolve to
  // the message in this thread so we can render a preview of what was quoted.
  const byWaId = new Map<string, ConversationMessage>();
  for (const m of data.messages) if (m.wa_message_id) byWaId.set(m.wa_message_id, m);
  const lastCustomerMessage = [...data.messages].reverse().find((m) => m.author === 'customer' && !m.deleted_at)?.content ?? undefined;
  // The "AI is replying" indicator: when the AI holds the conversation and
  // the last thing said was the customer's, the agent is composing a reply.
  const lastMessage = data.messages[data.messages.length - 1];
  // Only show "AI is replying" when the AI is actually going to reply: the
  // conversation is on auto AND the global kill switch is off.
  const showTyping =
    !searchOpen && !aiGloballyPaused && data.ai_status === 'auto' && !!lastMessage && lastMessage.author === 'customer' && !lastMessage.deleted_at;

  // A bottom sheet (actions / edit / forward) provides its own input surface,
  // so the composer must be hidden while one is open - otherwise its text box
  // stacks under the sheet's, which reads as a duplicate input.
  const sheetOpen = !!menuFor || !!editingFor || !!forwardingFor;

  return (
    <FadeSlideIn style={{ flex: 1, backgroundColor: colors.s0 }}>
      {/* Lifts the composer + bottom sheets clear of the soft keyboard. Wraps
          the whole screen so KAV measures its own frame and computes the exact
          overlap - correct under edge-to-edge regardless of where the root sits. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      {header}
      <FlowProgress steps={data.flow_progress.steps} currentStep={data.flow_progress.current_step} completedSteps={data.flow_progress.completed_steps} />
      <AiStatusBar conversationId={conversationId} aiStatus={data.ai_status} globallyPaused={aiGloballyPaused} client={client} onChanged={invalidate} />
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingVertical: 16, paddingHorizontal: 14, gap: 13 }}
        onContentSizeChange={runInitialScroll}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        {visibleMessages.map((message, i) => {
          // A centered date pill precedes the first message of each new
          // calendar day (suppressed while searching, per design).
          const showDay = !searchOpen && (i === 0 || dayKey(message.sent_at) !== dayKey(visibleMessages[i - 1].sent_at));
          // A missed-call marker is a system row, not a chat bubble - it
          // renders as a centered card (design: conversation-01).
          const isMissedCall = message.kind === 'system' && message.content === 'missed_call';
          const quoted = message.quoted_wa_message_id ? byWaId.get(message.quoted_wa_message_id) : undefined;
          // The time footer prints only at the end of a run: the next message is
          // from another author, arrives >5min later, or this is the last message.
          const next = visibleMessages[i + 1];
          const showTime =
            !next ||
            next.author !== message.author ||
            new Date(next.sent_at).getTime() - new Date(message.sent_at).getTime() > RUN_GAP_MS;
          return (
            <Fragment key={message.message_id}>
              {showDay && <DateDivider label={dayLabel(message.sent_at)} />}
              {firstUnreadId === message.message_id && <UnreadDivider onLayout={onUnreadDividerLayout} />}
              {isMissedCall ? (
                <MissedCallCard sentAt={message.sent_at} />
              ) : (
                <MessageBubble index={i} message={message} quoted={quoted} showTime={showTime} onOpenMenu={setMenuFor} />
              )}
            </Fragment>
          );
        })}
        {showTyping && <TypingIndicator />}
        {searchOpen && q.length > 0 && visibleMessages.length === 0 && (
          <Text style={{ alignSelf: 'center', marginTop: 20, color: colors.t3, fontSize: 13, fontFamily: fonts.body }}>{L.search_none}</Text>
        )}
      </ScrollView>
      {data.pending_draft && (
        <ApprovalCard conversationId={conversationId} draft={data.pending_draft} customerMessage={lastCustomerMessage} customerName={customerName} onActionComplete={invalidate} />
      )}
      {!sheetOpen && (
        <ComposeBar
          conversationId={conversationId}
          client={client}
          onSent={invalidate}
          bottomInset={keyboardVisible ? 10 : insets.bottom}
          replyTo={replyingTo}
          onClearReply={() => setReplyingTo(null)}
        />
      )}
      </KeyboardAvoidingView>
      {menuFor && (
        <MessageActionsSheet
          message={menuFor}
          conversationId={conversationId}
          client={client}
          onClose={() => setMenuFor(null)}
          onEdit={(m) => {
            setMenuFor(null);
            setEditingFor(m);
          }}
          onReply={(m) => setReplyingTo(m)}
          onForward={(m) => setForwardingFor(m)}
          onChanged={invalidate}
        />
      )}
      {editingFor && (
        <EditMessageSheet
          message={editingFor}
          conversationId={conversationId}
          client={client}
          onClose={() => setEditingFor(null)}
          onChanged={invalidate}
        />
      )}
      {forwardingFor && (
        <ForwardSheet
          message={forwardingFor}
          conversationId={conversationId}
          client={client}
          onClose={() => setForwardingFor(null)}
          onDone={invalidate}
        />
      )}
    </FadeSlideIn>
  );
}

// A centered day pill separating message groups (design: m.showDay).
function DateDivider({ label }: { label: string }) {
  return (
    <View style={{ alignSelf: 'center', backgroundColor: colors.s2, borderWidth: 1, borderColor: colors.line, borderRadius: 9, paddingVertical: 4, paddingHorizontal: 12 }}>
      <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.4, color: colors.t3 }}>{label}</Text>
    </View>
  );
}

// A full-width "unread messages" marker (WhatsApp-style), rendered just above
// the first unread message so opening a thread lands there. onLayout reports its
// y so the screen can scroll it to the top of the viewport.
function UnreadDivider({ onLayout }: { onLayout: (e: LayoutChangeEvent) => void }) {
  return (
    <View onLayout={onLayout} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
      <Text style={{ fontSize: 10.5, fontFamily: fonts.bodyBold, letterSpacing: 0.6, textTransform: 'uppercase', color: colors.sage }}>Unread messages</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
    </View>
  );
}

// The animated "AI is replying" bubble (design: typingVisible). A sage,
// right-aligned bubble with three pulseGlow dots (staggered 0/.2/.4s) and
// the "writing a reply…" caption. Mirrors the agent-side bubble treatment.
function TypingIndicator() {
  return (
    <FadeSlideIn fade={false} style={{ alignSelf: 'flex-end', alignItems: 'flex-end', gap: 3 }}>
      <Text style={{ fontSize: 10, fontFamily: fonts.bodyBold, letterSpacing: 0.6, textTransform: 'uppercase', color: colors.sage }}>posé AI</Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          backgroundColor: colors.sageDim,
          borderWidth: 1,
          borderColor: 'rgba(168,198,160,0.32)',
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          borderBottomRightRadius: 7,
          borderBottomLeftRadius: 20,
          paddingVertical: 11,
          paddingHorizontal: 14,
        }}
      >
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {[0, 200, 400].map((delay) => (
            <PulseView key={delay} period={1200} delay={delay} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.sage }} />
          ))}
        </View>
        <Text style={{ fontSize: 11.5, color: colors.sage, fontFamily: fonts.body }}>{L.ai_typing}</Text>
      </View>
    </FadeSlideIn>
  );
}

function ConversationHeader({
  customerName,
  insetsTop,
  onBack,
  onOpenCustomer,
  searchOpen,
  searchQuery,
  onToggleSearch,
  onSearchChange,
}: {
  customerName: string;
  insetsTop: number;
  onBack: () => void;
  onOpenCustomer?: () => void;
  searchOpen: boolean;
  searchQuery: string;
  onToggleSearch: () => void;
  onSearchChange: (text: string) => void;
}) {
  return (
    <View style={{ paddingTop: insetsTop + 8, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.s0 }}>
      <View style={{ paddingHorizontal: 12, paddingBottom: 9, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable onPress={onBack} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 27, color: colors.sage, marginTop: -3 }}>{Platform.OS === 'android' ? '←' : '‹'}</Text>
        </Pressable>
        <Avatar name={customerName} size={37} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: 15.5, fontFamily: fonts.bodyBold, letterSpacing: 0.15, color: colors.tx }}>{customerName}</Text>
          <Text style={{ fontSize: 11.5, color: colors.t3, fontFamily: fonts.body }}>{L.channel}</Text>
        </View>
        <Pressable onPress={onToggleSearch} accessibilityLabel="Search" hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
          <SearchIcon color={colors.t2} />
        </Pressable>
        {onOpenCustomer && (
          <Pressable onPress={onOpenCustomer} accessibilityLabel="Customer" hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
            <DotsIcon color={colors.t2} />
          </Pressable>
        )}
      </View>
      {searchOpen && (
        <View style={{ paddingHorizontal: 12, paddingBottom: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 }}>
            <SearchIcon color={colors.t3} />
            <TextInput
              style={{ flex: 1, minWidth: 0, fontSize: 14, color: colors.tx, fontFamily: fonts.body, padding: 0 }}
              placeholder={L.search_ph}
              placeholderTextColor={colors.t3}
              value={searchQuery}
              onChangeText={onSearchChange}
              autoFocus
            />
            <Pressable onPress={onToggleSearch} hitSlop={8}>
              <Text style={{ color: colors.t3, fontSize: 15 }}>✕</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function AiStatusBar({
  conversationId,
  aiStatus,
  globallyPaused,
  client,
  onChanged,
}: {
  conversationId: string;
  aiStatus: ConversationDetail['ai_status'];
  globallyPaused: boolean;
  client: ApiClient;
  onChanged: () => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  // When the global kill switch is on it overrides the per-conversation status:
  // the AI is off everywhere, so show that plainly and offer no per-chat button
  // (the switch lives in Settings / the inbox pill).
  const { label, accent, dim } = globallyPaused
    ? { label: 'AI off · kill switch on', accent: colors.amber, dim: colors.amberDim }
    : AI_STATUS[aiStatus];
  const showTakeOver = !globallyPaused && aiStatus === 'auto';
  const showResume = !globallyPaused && aiStatus === 'manual';

  async function run(action: () => Promise<unknown>) {
    setIsSubmitting(true);
    try {
      await action();
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: dim, borderBottomWidth: 1, borderBottomColor: colors.line }}>
      <View style={{ width: 7, height: 7 }}>
        {showTakeOver && <Ring size={7} color={accent} />}
        <PulseView period={2000} style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: accent }} />
      </View>
      <Text style={{ flex: 1, fontSize: 12.5, color: accent, fontFamily: fonts.bodySemibold }}>{label}</Text>
      {/* Design shows Take over only in auto, Resume AI only in manual; while
          paused/awaiting-approval (or globally off) the banner carries no button. */}
      {showTakeOver && (
        <StatusButton label="Take over" variant="outline" onPress={() => void run(() => takeoverConversation(client, conversationId))} disabled={isSubmitting} />
      )}
      {showResume && (
        <StatusButton label="Resume AI" variant="filled" onPress={() => void run(() => resumeConversation(client, conversationId))} disabled={isSubmitting} />
      )}
    </View>
  );
}

function StatusButton({ label, variant, onPress, disabled }: { label: string; variant: 'outline' | 'filled'; onPress: () => void; disabled?: boolean }) {
  const filled = variant === 'filled';
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      style={{
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: 9,
        backgroundColor: filled ? colors.sage : colors.s2,
        borderWidth: filled ? 0 : 1,
        borderColor: colors.line2,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ fontSize: 12.5, fontFamily: fonts.bodyBold, color: filled ? colors.bg : colors.tx }}>{label}</Text>
    </PressableScale>
  );
}

function ComposeBar({
  conversationId,
  client,
  onSent,
  bottomInset,
  replyTo,
  onClearReply,
}: {
  conversationId: string;
  client: ApiClient;
  onSent: () => void;
  bottomInset: number;
  replyTo: ConversationMessage | null;
  onClearReply: () => void;
}) {
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [hasError, setHasError] = useState(false);

  async function handleSend() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setIsSending(true);
    setHasError(false);
    try {
      // When a reply is staged, quote its message id so WhatsApp threads it.
      await sendManualMessage(client, conversationId, trimmed, replyTo?.message_id);
      setText('');
      onClearReply();
      onSent();
    } catch {
      setHasError(true);
    } finally {
      setIsSending(false);
    }
  }

  async function handleAttachImage() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset) return;

    setIsSending(true);
    setHasError(false);
    try {
      const contentType = asset.mimeType ?? 'image/jpeg';
      const { media_s3_key, upload_url } = await requestMediaUploadUrl(client, conversationId, contentType);
      await uploadMediaFile(upload_url, asset.uri, contentType);
      await sendManualImageMessage(client, conversationId, media_s3_key, text.trim());
      setText('');
      onSent();
    } catch {
      setHasError(true);
    } finally {
      setIsSending(false);
    }
  }

  const canSend = !isSending && text.trim().length > 0;
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.line, paddingHorizontal: 12, paddingTop: 8, paddingBottom: Math.max(bottomInset, 12), gap: 7, backgroundColor: colors.s2 }}>
      {hasError && <Text style={{ fontSize: 13, color: colors.danger, fontFamily: fonts.body }}>Could not send this message. Try again.</Text>}
      {replyTo && <ReplyPreview message={replyTo} onCancel={onClearReply} />}
      <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 3, paddingHorizontal: 9, borderRadius: 8, backgroundColor: colors.sageDim, borderWidth: 1, borderColor: colors.line }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.sage }} />
        <Text style={{ fontSize: 10.5, fontFamily: fonts.bodyBold, color: colors.sage }}>{L.channel}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <PressableScale onPress={() => void handleAttachImage()} disabled={isSending} accessibilityLabel="Attach" hitSlop={6} style={{ width: 38, height: 38, borderRadius: radius.round, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 23, color: colors.t2, marginTop: -2 }}>+</Text>
        </PressableScale>
        <TextInput
          style={{ flex: 1, minHeight: 40, maxHeight: 110, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 20, paddingHorizontal: 15, paddingVertical: 9, fontSize: 14, color: colors.tx, fontFamily: fonts.body }}
          placeholder={L.type_ph}
          placeholderTextColor={colors.t3}
          value={text}
          onChangeText={setText}
          multiline
        />
        <PressableScale
          onPress={() => void handleSend()}
          disabled={!canSend}
          accessibilityLabel="Send"
          style={{ width: 38, height: 38, borderRadius: radius.round, backgroundColor: canSend ? colors.sage : colors.s1, borderWidth: canSend ? 0 : 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ fontSize: 19, fontFamily: fonts.bodyBold, color: canSend ? colors.bg : colors.t3, marginTop: -2 }}>→</Text>
        </PressableScale>
      </View>
    </View>
  );
}

function MessageBubble({ message, index, quoted, showTime, onOpenMenu }: { message: ConversationMessage; index: number; quoted?: ConversationMessage; showTime: boolean; onOpenMenu: (message: ConversationMessage) => void }) {
  const b = BUBBLE[message.author];
  const rightSide = b.align === 'flex-end';
  const isOwn = message.author !== 'customer';
  const deleted = !!message.deleted_at;
  const ticks = statusTicks(message);
  const bubbleRadius = {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomLeftRadius: rightSide ? 20 : 7,
    borderBottomRightRadius: rightSide ? 7 : 20,
  } as const;
  const pad =
    deleted || message.kind === 'text'
      ? { paddingVertical: 10, paddingHorizontal: 13 }
      : message.kind === 'image' && message.media_url
        ? { padding: 4 }
        : { paddingVertical: 7, paddingHorizontal: 9 };

  return (
    <FadeSlideIn fade={false} delay={Math.min(index, 8) * 45} style={{ alignSelf: b.align, maxWidth: '83%', gap: 3 }}>
      {b.label && !deleted && (
        <Text style={{ fontSize: 10, fontFamily: fonts.bodyBold, letterSpacing: 0.6, textTransform: 'uppercase', color: b.labelColor, alignSelf: 'flex-end' }}>{b.label}</Text>
      )}
      {/* Long-press opens the message-actions sheet (design: msgMenu). No
          inline Edit/Delete - that surface was invented and has been removed. */}
      <Pressable
        testID={`message-${message.message_id}`}
        onLongPress={deleted ? undefined : () => onOpenMenu(message)}
        style={[
          {
            backgroundColor: deleted ? 'transparent' : b.bg,
            borderWidth: 1,
            borderStyle: deleted ? 'dashed' : 'solid',
            borderColor: deleted ? colors.line2 : b.border,
          },
          pad,
          bubbleRadius,
        ]}
      >
        {deleted ? (
          <Text style={{ fontSize: 14.5, fontStyle: 'italic', color: colors.t3, fontFamily: fonts.body }}>Message deleted</Text>
        ) : (
          <>
            {quoted && <QuotedSnippet message={quoted} />}
            <MessageContent message={message} />
          </>
        )}
      </Pressable>
      {!deleted && <ReactionBadges reactions={message.reactions} align={b.align} />}
      {/* The time prints only at the end of a run (grouped, WhatsApp-style), but
          delivery ticks stay on every own message, so the footer also shows for a
          mid-run own message to carry its ticks. */}
      {(showTime || (isOwn && !deleted)) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: b.align }}>
          {showTime && <Text style={{ fontSize: 10, color: colors.t3, fontFamily: fonts.body }}>{formatMessageTime(message.sent_at)}</Text>}
          {isOwn && !deleted && (
            ticks.text === 'Failed' ? (
              <Text style={{ fontSize: 10, fontFamily: fonts.bodyBold, color: ticks.color, marginLeft: 1 }}>{ticks.text}</Text>
            ) : (
              <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: -1.5, color: ticks.color, lineHeight: 11, marginLeft: 1 }}>{ticks.text}</Text>
            )
          )}
        </View>
      )}
    </FadeSlideIn>
  );
}

function BubbleAction({ label, color, onPress, disabled }: { label: string; color: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={{ opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontSize: 12.5, fontFamily: fonts.bodySemibold, color }}>{label}</Text>
    </Pressable>
  );
}

// Inline media (SPEC.md 9.6): images preview inline (tap to open full),
// audio gets a play/pause player, documents open in the OS handler. When
// media_url is not ready yet (e.g. still presigning) we show a labelled
// placeholder ("📷 Photo" / "🎤 Voice note" / "📄 Document") rather than a
// blank bubble or a raw "[image attachment]" debug string.
function MessageContent({ message }: { message: ConversationMessage }) {
  if (message.kind === 'image') {
    if (!message.media_url) return <MediaPlaceholder label="📷 Photo" caption={message.content} />;
    return <ImageMessage url={message.media_url} caption={message.content} />;
  }
  if (message.kind === 'audio') {
    if (!message.media_url) return <MediaPlaceholder label="🎤 Voice note" caption={message.content} />;
    return <AudioPlayer url={message.media_url} />;
  }
  if (message.kind === 'document') {
    if (!message.media_url) return <MediaPlaceholder label="📄 Document" caption={message.content} />;
    const mediaUrl = message.media_url;
    return (
      <Pressable onPress={() => void Linking.openURL(mediaUrl)}>
        <Text style={{ fontSize: 14.5, color: colors.sage, fontFamily: fonts.bodySemibold }}>{message.content || '📄 Open document'}</Text>
      </Pressable>
    );
  }
  if (message.kind === 'location') {
    return <LocationCard content={message.content} />;
  }
  const text = message.kind === 'text' ? (message.content ?? '') : `[${message.kind} attachment]`;
  return <Text style={{ fontSize: 14.5, color: colors.tx, fontFamily: fonts.body, lineHeight: 21 }}>{text}</Text>;
}

// An inline image bubble. The presigned URL previews in the bubble at a
// sensible max width; tapping opens a full-screen in-app viewer (a dark-scrim
// Modal, tap to dismiss) rather than kicking the user out to a browser. A
// failed load (e.g. an expired presign) falls back to the "📷 Photo"
// placeholder so the bubble degrades gracefully instead of showing blank.
const IMAGE_MAX_WIDTH = 240;

function ImageMessage({ url, caption }: { url: string; caption: string | null }) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);

  if (failed) return <MediaPlaceholder label="📷 Photo" caption={caption} />;

  return (
    <View>
      <Pressable onPress={() => setViewerOpen(true)} accessibilityLabel="Open photo">
        <View style={{ width: IMAGE_MAX_WIDTH, aspectRatio: 1, borderRadius: 11, overflow: 'hidden', backgroundColor: colors.field }}>
          <Image
            testID="message-image"
            source={{ uri: url }}
            style={{ width: '100%', height: '100%' }}
            resizeMode="cover"
            onLoadEnd={() => setLoading(false)}
            onError={() => setFailed(true)}
          />
          {loading && (
            <View style={{ ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={colors.sage} />
            </View>
          )}
        </View>
      </Pressable>
      {caption ? <Text style={{ fontSize: 14.5, color: colors.tx, marginTop: 5, marginHorizontal: 6, marginBottom: 3, fontFamily: fonts.body }}>{caption}</Text> : null}
      <Modal visible={viewerOpen} transparent animationType="fade" onRequestClose={() => setViewerOpen(false)}>
        <Pressable
          accessibilityLabel="Close photo"
          onPress={() => setViewerOpen(false)}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' }}
        >
          <Image
            testID="message-image-full"
            source={{ uri: url }}
            style={{ width: '100%', height: '100%' }}
            resizeMode="contain"
          />
        </Pressable>
      </Modal>
    </View>
  );
}

// A labelled stand-in for a media message whose file isn't available yet
// (media_url null). Shows the media glyph + label and any text caption.
function MediaPlaceholder({ label, caption }: { label: string; caption: string | null }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ fontSize: 14.5, color: colors.t2, fontFamily: fonts.bodySemibold }}>{label}</Text>
      {caption ? <Text style={{ fontSize: 14, color: colors.tx, fontFamily: fonts.body, lineHeight: 20 }}>{caption}</Text> : null}
    </View>
  );
}

function AudioPlayer({ url }: { url: string }) {
  const player = useAudioPlayer(url);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text style={{ fontSize: 15 }}>🎤</Text>
      <BubbleAction label="Play" color={colors.sage} onPress={() => player.play()} />
      <BubbleAction label="Pause" color={colors.t2} onPress={() => player.pause()} />
      <Text style={{ fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>Voice note</Text>
    </View>
  );
}
