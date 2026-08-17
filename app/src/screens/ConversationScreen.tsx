import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchConversationDetail, type ConversationMessage } from '../api/conversationDetail';
import type { ConversationSummary } from '../api/conversations';
import { markConversationRead } from '../api/read';
import { fetchTenantSettings } from '../api/tenant';
import { createBooking, fetchBookings } from '../api/bookings';
import { fetchServices } from '../api/services';
import { sendManualMessage, takeoverConversation } from '../api/takeover';
import { useAiBlocked } from '../hooks/useAiBlocked';
import { useApiClient } from '../api/useApiClient';
import { FadeSlideIn } from '../components/anim';
import { ErrorState } from '../components/ErrorState';
import { ApprovalCard } from '../components/ApprovalCard';
import { Avatar } from '../components/Avatar';
import { FlowProgress } from '../components/FlowProgress';
import { SearchGlyph } from '../components/Glyphs';
import { AiStatusBar } from '../components/conversation/AiStatusBar';
import { ComposeBar } from '../components/conversation/ComposeBar';
import { DateDivider, UnreadDivider } from '../components/conversation/dividers';
import { MessageBubble } from '../components/conversation/MessageBubble';
import { BookingSheet } from '../components/conversation/BookingSheet';
import { callDirectionFor } from '../components/conversation/CallLogCard';
import { dayKey, dayLabel, firstUnreadMessageId } from '../components/conversation/meta';
import { TypingIndicator } from '../components/conversation/TypingIndicator';
import { EditMessageSheet, ForwardSheet, MessageActionsSheet } from '../components/MessageActionsSheet';
import type { InboxStackParamList } from '../navigation/types';
import { Toast } from '../components/Toast';
import { addressLine } from '../utils/address';
import { colors, fonts } from '../theme';

// Conversation, ported from the posé prototype (isConversation): sticky
// header with tinted avatar + search/contact controls, the booking-flow
// chip strip, the four-state AI status strip, the bubble thread with date
// separators / unread divider / typing indicator, the in-thread approval
// card, and the composer. SPEC.md 10.2. Copy resolves through i18n; all
// send/takeover/approval/edit/delete/react/forward transport is the real
// API.

// The header's channel subline is channel data, not copy: the prototype
// takes it from CH[channel].label and it reads "WhatsApp" in every locale.
const CHANNEL_LABEL = 'WhatsApp';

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

export function ConversationScreen() {
  const { t, i18n } = useTranslation();
  const route = useRoute<RouteProp<InboxStackParamList, 'Conversation'>>();
  const navigation = useNavigation<NativeStackNavigationProp<InboxStackParamList, 'Conversation'>>();
  const insets = useSafeAreaInsets();
  const { conversationId, customerName } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  // The message the actions/edit/forward sheets are open for (design:
  // msgMenu / editingId / forwardFor) and the staged reply quote.
  const [menuFor, setMenuFor] = useState<ConversationMessage | null>(null);
  const [editingFor, setEditingFor] = useState<ConversationMessage | null>(null);
  const [forwardingFor, setForwardingFor] = useState<ConversationMessage | null>(null);
  const [replyingTo, setReplyingTo] = useState<ConversationMessage | null>(null);
  // Session-local edit markers: the API does not return the messages.edited
  // flag, so only edits made in this session can show the "· edited" tag.
  const [editedIds, setEditedIds] = useState<Record<string, true>>({});
  // The centred "Booking confirmed · reply sent" pill after an approval
  // (design: cardDone). Session-local UI feedback; the actual reply and any
  // auto-shared address arrive as real messages via the poll.
  const [showConfirmedPill, setShowConfirmedPill] = useState(false);
  // In-chat booking sheet + its post-booking toast (FEATURES_HANDOFF §5).
  const [qbOpen, setQbOpen] = useState(false);
  const [bookedToast, setBookedToast] = useState(false);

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
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: () => fetchConversationDetail(client, conversationId),
    // Poll while the thread is open so incoming messages, reactions, and
    // delivery-status (✓/✓✓) receipts appear live without a manual refresh.
    refetchInterval: 6000,
    refetchOnWindowFocus: true,
  });
  // The global AI kill switch and the blocked-AI gate. Blocked = setup is
  // incomplete (no active service or no address): the status strip goes
  // danger and the typing / flow / approval surfaces are all suppressed,
  // every one derived from the shared useAiBlocked hook per the design's rule.
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client), refetchOnWindowFocus: true });
  // Services + the next fortnight of bookings feed the in-chat booking sheet,
  // fetched only once it is opened.
  const bkToday = new Date();
  const fmtDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const bkFrom = fmtDay(bkToday);
  const bkTo = fmtDay(new Date(bkToday.getFullYear(), bkToday.getMonth(), bkToday.getDate() + 13));
  const { data: qbServices } = useQuery({ queryKey: ['services'], queryFn: () => fetchServices(client), enabled: qbOpen, refetchOnWindowFocus: false });
  const { data: qbBookings } = useQuery({ queryKey: ['bookings', bkFrom, bkTo], queryFn: () => fetchBookings(client, bkFrom, bkTo), enabled: qbOpen, refetchOnWindowFocus: false });
  const aiGloballyPaused = tenant?.ai_globally_paused ?? false;
  const { blocked: aiBlocked } = useAiBlocked();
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

  // The post-booking toast auto-dismisses (it carries no undo action).
  useEffect(() => {
    if (!bookedToast) return;
    const id = setTimeout(() => setBookedToast(false), 3200);
    return () => clearTimeout(id);
  }, [bookedToast]);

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
          <ErrorState error={error} onRetry={() => void refetch()} />
        </View>
      </View>
    );
  }

  const invalidate = () => void queryClient.invalidateQueries({ queryKey });

  const addrLine = addressLine(tenant?.addr_street, tenant?.addr_zip, tenant?.addr_city);
  // On confirm: create the real booking, optionally send the confirmation
  // message, then take the conversation off the AI (so it cannot contradict a
  // slot just committed). Refresh + toast after. (FEATURES_HANDOFF §5.)
  const handleBookConfirm = ({ serviceId, startsAtISO, message, send }: { serviceId: string; startsAtISO: string; message: string; send: boolean }) => {
    setQbOpen(false);
    if (!customerId) return;
    void (async () => {
      try {
        await createBooking(client, { customer_id: customerId, service_id: serviceId, starts_at: startsAtISO });
        if (send && message.trim()) await sendManualMessage(client, conversationId, message.trim());
        await takeoverConversation(client, conversationId);
      } catch {
        // Best-effort; the 6s poll reconciles the real thread + status.
      }
      invalidate();
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      setBookedToast(true);
    })();
  };

  const q = searchQuery.trim().toLowerCase();
  const visibleMessages = q ? data.messages.filter((m) => (m.content ?? '').toLowerCase().includes(q)) : data.messages;
  // The unread divider anchor (design: divIdx). Suppressed while searching,
  // where dividers are hidden and the list is a filtered subset.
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
  const lastMessage = data.messages[data.messages.length - 1];
  // "posé AI is writing": only when the AI is actually about to reply - the
  // conversation is on auto, nothing blocks the AI, and the last word was
  // the customer's (design: typingVisible).
  const showTyping =
    !searchOpen &&
    !aiBlocked &&
    !aiGloballyPaused &&
    data.ai_status === 'auto' &&
    !!lastMessage &&
    lastMessage.author === 'customer' &&
    !lastMessage.deleted_at;
  // The flow rail shows whenever the AI still owns the conversation and there
  // is a flow to show - a completed flow still reads (n/n). Hidden on manual
  // (the provider took over) and when the AI is gated. (FEATURES_HANDOFF §3.)
  const showFlow =
    !aiBlocked &&
    !aiGloballyPaused &&
    data.ai_status !== 'manual' &&
    data.flow_progress.steps.length > 0;
  // The approval card is suppressed while the AI is blocked (it could not
  // have drafted anything actionable) - one boolean drives every surface.
  const showApproval = !!data.pending_draft && !aiBlocked;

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
        {showFlow && (
          <FlowProgress
            steps={data.flow_progress.steps}
            currentStep={data.flow_progress.current_step}
            completedSteps={data.flow_progress.completed_steps}
          />
        )}
        <AiStatusBar
          conversationId={conversationId}
          aiStatus={data.ai_status}
          globallyPaused={aiGloballyPaused}
          blocked={aiBlocked}
          client={client}
          onChanged={invalidate}
          onBookSession={() => setQbOpen(true)}
        />
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingTop: 16, paddingBottom: 18, paddingHorizontal: 14, gap: 13 }}
          onContentSizeChange={runInitialScroll}
          onScroll={onScroll}
          scrollEventThrottle={16}
        >
          {visibleMessages.map((message, i) => {
            const prev = i > 0 ? visibleMessages[i - 1] : null;
            // A centred date pill precedes the first message of each new
            // calendar day (suppressed while searching, per design).
            const showDay = !searchOpen && (!prev || dayKey(message.sent_at) !== dayKey(prev.sent_at));
            // The author label prints once per run of same-sender messages; a
            // day divider restarts the run, a call record interrupts it (§2).
            const prevIsCall = !!prev && prev.kind === 'system' && callDirectionFor(prev.content) !== null;
            const showLabel = !(prev && prev.author === message.author && dayKey(prev.sent_at) === dayKey(message.sent_at) && !prevIsCall);
            const quoted = message.quoted_wa_message_id ? byWaId.get(message.quoted_wa_message_id) : undefined;
            return (
              <Fragment key={message.message_id}>
                {showDay && <DateDivider label={dayLabel(message.sent_at)} />}
                {firstUnreadId === message.message_id && <UnreadDivider count={initialUnread} onLayout={onUnreadDividerLayout} />}
                <MessageBubble
                  message={message}
                  quoted={quoted}
                  customerName={customerName}
                  edited={!!editedIds[message.message_id]}
                  showLabel={showLabel}
                  onOpenMenu={setMenuFor}
                />
              </Fragment>
            );
          })}
          {showTyping && <TypingIndicator />}
          {/* The approval card lives in the thread flow, after the latest
              message (design: cardActive block). */}
          {showApproval && data.pending_draft && (
            <ApprovalCard
              conversationId={conversationId}
              draft={data.pending_draft}
              customerId={customerId}
              customerMessage={lastCustomerMessage}
              customerName={customerName}
              onActionComplete={invalidate}
              onApproved={() => setShowConfirmedPill(true)}
            />
          )}
          {showConfirmedPill && !data.pending_draft && <ConfirmedPill />}
          {searchOpen && q.length > 0 && visibleMessages.length === 0 && (
            <Text style={{ alignSelf: 'center', marginTop: 20, color: colors.t3, fontSize: 13, fontFamily: fonts.body }}>{t('search_none')}</Text>
          )}
        </ScrollView>
        {!sheetOpen && (
          <ComposeBar
            conversationId={conversationId}
            client={client}
            onSent={invalidate}
            bottomInset={keyboardVisible ? 10 : insets.bottom}
            replyTo={replyingTo}
            onClearReply={() => setReplyingTo(null)}
            customerName={customerName}
            onBookSession={() => setQbOpen(true)}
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
          onChanged={() => {
            // The server does not echo an edited flag back; remember the edit
            // locally so the bubble can carry its "· edited" marker.
            setEditedIds((prev) => ({ ...prev, [editingFor.message_id]: true }));
            invalidate();
          }}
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
      {qbOpen && (
        <BookingSheet
          visible={qbOpen}
          customerName={customerName}
          services={(qbServices ?? []).filter((s) => s.active)}
          bookings={qbBookings ?? []}
          addrLine={addrLine}
          accessNotes={tenant?.addr_access_txt ?? undefined}
          locale={i18n.language}
          onClose={() => setQbOpen(false)}
          onConfirm={handleBookConfirm}
        />
      )}
      {bookedToast && <Toast msg={t('toast_booked')} bottom={insets.bottom + 20} />}
    </FadeSlideIn>
  );
}

// The centred confirmation pill shown after an approval (design: cardDone).
function ConfirmedPill() {
  const { t } = useTranslation();
  return (
    <View
      style={{
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        backgroundColor: colors.sageDim,
        borderWidth: 1,
        borderColor: 'rgba(168,198,160,0.3)',
        borderRadius: 11,
        paddingVertical: 7,
        paddingHorizontal: 13,
        marginTop: 2,
      }}
    >
      <Text style={{ color: colors.sage, fontSize: 13 }}>✓</Text>
      <Text style={{ fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.sage }}>{t('confirmed_note')}</Text>
    </View>
  );
}

function DotsIcon({ color }: { color: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 2.5 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: color }} />
      ))}
    </View>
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
  const { t } = useTranslation();
  return (
    <View style={{ paddingTop: insetsTop + 8, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.s0 }}>
      <View style={{ paddingHorizontal: 12, paddingBottom: 9, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable onPress={onBack} accessibilityLabel={t('onb_back')} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 27, color: colors.sage, marginTop: -3 }}>{Platform.OS === 'android' ? '←' : '‹'}</Text>
        </Pressable>
        {/* The avatar + name block routes to the contact sheet, matching the
            prototype's openConvCustomer header button. */}
        <Pressable
          onPress={onOpenCustomer}
          disabled={!onOpenCustomer}
          accessibilityLabel={t('customer')}
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}
        >
          <Avatar name={customerName} size={37} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 15.5, fontFamily: fonts.bodyBold, letterSpacing: 0.15, color: colors.tx }}>{customerName}</Text>
            <Text style={{ fontSize: 11.5, color: colors.t3, fontFamily: fonts.body }}>{CHANNEL_LABEL}</Text>
          </View>
        </Pressable>
        <Pressable onPress={onToggleSearch} accessibilityLabel={t('app_search')} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
          <SearchGlyph color={colors.t2} size={15} />
        </Pressable>
        {onOpenCustomer && (
          <Pressable onPress={onOpenCustomer} accessibilityLabel={t('app_customer')} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
            <DotsIcon color={colors.t2} />
          </Pressable>
        )}
      </View>
      {searchOpen && (
        <View style={{ paddingHorizontal: 12, paddingBottom: 10 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              backgroundColor: colors.field,
              borderWidth: 1,
              borderColor: colors.line2,
              borderRadius: 12,
              paddingHorizontal: 12,
              paddingVertical: 9,
            }}
          >
            <SearchGlyph color={colors.t3} size={15} />
            <TextInput
              style={{ flex: 1, minWidth: 0, fontSize: 14, color: colors.tx, fontFamily: fonts.body, padding: 0 }}
              placeholder={t('search_conv_ph')}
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
