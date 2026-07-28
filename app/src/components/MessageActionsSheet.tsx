import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { ApiClient } from '../api/client';
import type { ConversationMessage } from '../api/conversationDetail';
import { searchCustomers, type CustomerSearchResult } from '../api/customer';
import { deleteMessage, editMessage } from '../api/messageActions';
import { forwardMessage, reactToMessage } from '../api/messageExtras';
import { PressableScale, SheetUp } from './anim';
import { Avatar } from './Avatar';
import '../i18n';
import { colors, em, fonts } from '../theme';

// The message-actions bottom sheet (design: conversation-02 msgMenu). Long
// -pressing a bubble opens it. Chrome ported 1:1 from the prototype: a
// reaction row, a Reply/Forward/Copy row, then Edit / Delete / Cancel.
// Copy comes from the design's msg_*/fwd_* keys; the forward search field,
// empty state and error have no design counterpart (app_* keys).
//
// All rows are live: the reaction row hits the react endpoint (tapping the
// active emoji removes it), Reply opens the quote composer, Forward opens the
// target picker, Edit + Delete use the outbound edit/delete envelopes, Copy is
// clipboard-only.

// E.164: a leading + then 6-15 digits. Mirrors the API's phone validation.
const E164 = /^\+\d{6,15}$/;

// The quick-reaction palette shown across the top of the sheet.
const REACTIONS = ['❤️', '👍', '😊', '🙏', '✅', '😮'] as const;

function Backdrop({ onPress }: { onPress: () => void }) {
  return <Pressable onPress={onPress} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,5,5,0.55)' }} />;
}

function Grabber() {
  return <View style={{ width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line2, alignSelf: 'center', marginTop: 4, marginBottom: 8 }} />;
}

// Reply / Forward glyphs: a rounded corner with a small triangle head,
// mirrored per direction (design draws these in CSS).
function ReplyIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 17, height: 11 }}>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 17, height: 11, borderColor: color, borderWidth: 2, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 4 }} />
      <View style={{ position: 'absolute', left: -1, top: -1, width: 0, height: 0, borderTopWidth: 4, borderBottomWidth: 4, borderRightWidth: 6, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: color }} />
    </View>
  );
}

function ForwardIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 17, height: 11 }}>
      <View style={{ position: 'absolute', right: 0, top: 0, width: 17, height: 11, borderColor: color, borderWidth: 2, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 4 }} />
      <View style={{ position: 'absolute', right: -1, top: -1, width: 0, height: 0, borderTopWidth: 4, borderBottomWidth: 4, borderLeftWidth: 6, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: color }} />
    </View>
  );
}

function CopyIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 15, height: 15 }}>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 11, height: 11, borderWidth: 2, borderColor: color, borderRadius: 3 }} />
      <View style={{ position: 'absolute', right: 0, bottom: 0, width: 11, height: 11, borderWidth: 2, borderColor: color, borderRadius: 3, backgroundColor: colors.s2 }} />
    </View>
  );
}

function QuickAction({ icon, label, onPress }: { icon: React.ReactNode; label: string; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      style={{ flex: 1, alignItems: 'center', gap: 7, paddingVertical: 12, paddingHorizontal: 4, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}
    >
      {icon}
      <Text style={{ fontSize: 11.5, fontFamily: fonts.bodyBold, color: colors.t2 }}>{label}</Text>
    </PressableScale>
  );
}

export function MessageActionsSheet({
  message,
  conversationId,
  client,
  onClose,
  onEdit,
  onReply,
  onForward,
  onChanged,
}: {
  message: ConversationMessage;
  conversationId: string;
  client: ApiClient;
  onClose: () => void;
  onEdit: (message: ConversationMessage) => void;
  onReply: (message: ConversationMessage) => void;
  onForward: (message: ConversationMessage) => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Only an own text message confirmed by WhatsApp can be edited/deleted -
  // matches the API (needs wa_message_id, not already deleted).
  const canModify = message.author !== 'customer' && message.kind === 'text' && !!message.wa_message_id && !message.deleted_at;
  const canCopy = !!message.content && !message.deleted_at;
  // Reacting / forwarding need a WhatsApp-confirmed, live message (the API
  // 409s otherwise). Our current reaction is the actor:'agent' entry.
  const canReact = !!message.wa_message_id && !message.deleted_at;
  const canForward = !!message.wa_message_id && !message.deleted_at;
  const myReaction = message.reactions?.find((r) => r.actor === 'agent')?.emoji;

  async function handleReact(emoji: string) {
    // Tapping the active emoji removes it; tapping another replaces it.
    const next = emoji === myReaction ? '' : emoji;
    setIsSubmitting(true);
    try {
      await reactToMessage(client, conversationId, message.message_id, next);
      onChanged();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCopy() {
    if (message.content) await Clipboard.setStringAsync(message.content);
    onClose();
  }

  async function handleDelete() {
    setIsSubmitting(true);
    try {
      await deleteMessage(client, conversationId, message.message_id);
      onChanged();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 40, justifyContent: 'flex-end' }}>
      <Backdrop onPress={onClose} />
      <SheetUp style={{ backgroundColor: colors.s2, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderTopColor: colors.line2, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 16 }}>
        <Grabber />
        {/* Reaction row - tapping an emoji reacts; tapping the active one removes it. */}
        {canReact && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 5, paddingTop: 2, paddingHorizontal: 4, paddingBottom: 10, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: colors.line }}>
            {REACTIONS.map((emoji) => {
              const active = emoji === myReaction;
              return (
                <Pressable
                  key={emoji}
                  accessibilityLabel={t('app_react', { emoji })}
                  disabled={isSubmitting}
                  onPress={() => void handleReact(emoji)}
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 23,
                    backgroundColor: active ? colors.sageDim : colors.s1,
                    borderWidth: 1,
                    borderColor: active ? 'rgba(168,198,160,0.45)' : colors.line,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 21 }}>{emoji}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        <View style={{ flexDirection: 'row', gap: 7, paddingHorizontal: 2, paddingBottom: 8 }}>
          <QuickAction
            icon={<ReplyIcon color={colors.sage} />}
            label={t('msg_reply')}
            onPress={() => {
              onReply(message);
              onClose();
            }}
          />
          {canForward && (
            <QuickAction
              icon={<ForwardIcon color={colors.blue} />}
              label={t('msg_forward')}
              onPress={() => {
                onForward(message);
                onClose();
              }}
            />
          )}
          {canCopy && <QuickAction icon={<CopyIcon color={colors.t2} />} label={t('msg_copy')} onPress={() => void handleCopy()} />}
        </View>
        {canModify && (
          <Pressable onPress={() => onEdit(message)} disabled={isSubmitting} style={{ paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12 }}>
            <Text style={{ fontSize: 15, fontFamily: fonts.bodySemibold, color: colors.tx }}>{t('msg_edit')}</Text>
          </Pressable>
        )}
        {canModify && (
          <Pressable onPress={() => void handleDelete()} disabled={isSubmitting} style={{ paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, opacity: isSubmitting ? 0.5 : 1 }}>
            <Text style={{ fontSize: 15, fontFamily: fonts.bodySemibold, color: colors.danger }}>{t('msg_delete')}</Text>
          </Pressable>
        )}
        <Pressable onPress={onClose} style={{ marginTop: 6, paddingVertical: 14, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, alignItems: 'center' }}>
          <Text style={{ fontSize: 15, fontFamily: fonts.bodyBold, color: colors.t2 }}>{t('cancel')}</Text>
        </Pressable>
      </SheetUp>
    </View>
  );
}

// The edit sheet (design: editOpen) - a slide-up textarea with Cancel /
// Save, reached from the actions sheet's Edit. Wired to the real
// editMessage API (outbound edit envelope).
export function EditMessageSheet({
  message,
  conversationId,
  client,
  onClose,
  onChanged,
}: {
  message: ConversationMessage;
  conversationId: string;
  client: ApiClient;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(message.content ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSave() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setIsSubmitting(true);
    try {
      await editMessage(client, conversationId, message.message_id, trimmed);
      onChanged();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 41, justifyContent: 'flex-end' }}
    >
      <Backdrop onPress={onClose} />
      <SheetUp style={{ backgroundColor: colors.s2, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderTopColor: colors.line2, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18 }}>
        <Grabber />
        <Text style={{ fontSize: 12.5, fontFamily: fonts.bodyBold, letterSpacing: 0.5, textTransform: 'uppercase', color: colors.t3, marginBottom: 9 }}>{t('edit_title')}</Text>
        <TextInput
          style={{ minHeight: 96, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 13, paddingVertical: 12, paddingHorizontal: 14, fontSize: 14.5, lineHeight: 21, color: colors.tx, fontFamily: fonts.body, textAlignVertical: 'top' }}
          value={text}
          onChangeText={setText}
          multiline
          autoFocus
        />
        <View style={{ flexDirection: 'row', gap: 9, marginTop: 12 }}>
          <PressableScale
            onPress={onClose}
            disabled={isSubmitting}
            style={{ paddingVertical: 13, paddingHorizontal: 18, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2 }}
          >
            <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.t2 }}>{t('cancel')}</Text>
          </PressableScale>
          <PressableScale
            onPress={() => void handleSave()}
            disabled={isSubmitting || text.trim().length === 0}
            style={{ flex: 1, paddingVertical: 13, borderRadius: 13, backgroundColor: colors.sage, alignItems: 'center', opacity: isSubmitting || text.trim().length === 0 ? 0.5 : 1 }}
          >
            <Text style={{ fontSize: 14.5, fontFamily: fonts.bodyBold, color: colors.bg }}>{t('save')}</Text>
          </PressableScale>
        </View>
      </SheetUp>
    </KeyboardAvoidingView>
  );
}

// The forward target picker (design: forwardOpen). A contact list where
// every row carries its own Send button that flips to a sage-tinted Sent
// once the forward lands - the sheet stays open so a message can go to
// several contacts. There is no list-all customers endpoint, so rows come
// from the live search (min 2 chars); a typed E.164 number is offered as
// its own target row.
export function ForwardSheet({
  message,
  conversationId,
  client,
  onClose,
  onDone,
}: {
  message: ConversationMessage;
  conversationId: string;
  client: ApiClient;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CustomerSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  // Numbers this message has already been forwarded to (design: forwardSent).
  const [sentTo, setSentTo] = useState<Record<string, true>>({});
  const [hasError, setHasError] = useState(false);

  // Live contact search, debounced, once the query is specific enough. All
  // state updates happen inside the timer callback (never synchronously in the
  // effect body) and a "cancelled" guard keeps a slow response from a stale
  // query from clobbering a newer one.
  useEffect(() => {
    const q = query.trim();
    let cancelled = false;
    const handle = setTimeout(() => {
      if (q.length < 2) {
        setResults([]);
        setSearching(false);
        return;
      }
      setSearching(true);
      searchCustomers(client, q)
        .then((rows) => {
          if (!cancelled) setResults(rows);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, client]);

  const typedNumber = query.trim();
  const canSendTyped = E164.test(typedNumber);

  async function handleForward(toPhoneNumber: string) {
    if (sentTo[toPhoneNumber]) return;
    setSendingTo(toPhoneNumber);
    setHasError(false);
    try {
      await forwardMessage(client, conversationId, message.message_id, toPhoneNumber);
      setSentTo((prev) => ({ ...prev, [toPhoneNumber]: true }));
      onDone();
    } catch {
      setHasError(true);
    } finally {
      setSendingTo(null);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 42, justifyContent: 'flex-end' }}
    >
      <Backdrop onPress={onClose} />
      <SheetUp
        style={{
          backgroundColor: colors.s2,
          borderTopLeftRadius: 22,
          borderTopRightRadius: 22,
          borderTopWidth: 1,
          borderTopColor: colors.line2,
          paddingTop: 8,
          paddingBottom: 18,
          maxHeight: '74%',
        }}
      >
        <Grabber />
        <Text
          style={{
            fontSize: 11,
            fontFamily: fonts.bodyBold,
            letterSpacing: em(11, 0.13),
            textTransform: 'uppercase',
            color: colors.t3,
            paddingHorizontal: 20,
            paddingBottom: 10,
          }}
        >
          {t('fwd_title')}
        </Text>
        <View style={{ marginHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 13, paddingHorizontal: 14 }}>
          <TextInput
            style={{ flex: 1, minWidth: 0, paddingVertical: 12, fontSize: 14.5, color: colors.tx, fontFamily: fonts.body }}
            placeholder={t('app_search_contacts')}
            placeholderTextColor={colors.t3}
            value={query}
            onChangeText={setQuery}
            autoFocus
            autoCapitalize="none"
          />
          {searching && <ActivityIndicator color={colors.sage} size="small" />}
        </View>
        {hasError && <Text style={{ fontSize: 13, color: colors.danger, fontFamily: fonts.body, marginTop: 8, paddingHorizontal: 20 }}>{t('app_forward_error')}</Text>}
        <ScrollView style={{ maxHeight: 260, marginTop: 8 }} keyboardShouldPersistTaps="handled">
          {canSendTyped && (
            <ForwardRow
              name={typedNumber}
              sent={!!sentTo[typedNumber]}
              busy={sendingTo === typedNumber}
              onSend={() => void handleForward(typedNumber)}
            />
          )}
          {results.map((c) => (
            <ForwardRow
              key={c.customer_id}
              name={c.display_name || c.phone_number}
              subtitle={c.display_name ? c.phone_number : undefined}
              sent={!!sentTo[c.phone_number]}
              busy={sendingTo === c.phone_number}
              onSend={() => void handleForward(c.phone_number)}
            />
          ))}
          {!searching && query.trim().length >= 2 && results.length === 0 && !canSendTyped && (
            <Text style={{ fontSize: 13, color: colors.t3, fontFamily: fonts.body, paddingVertical: 14, textAlign: 'center' }}>{t('app_forward_none')}</Text>
          )}
        </ScrollView>
        <Pressable onPress={onClose} style={{ marginTop: 6, marginHorizontal: 16, paddingVertical: 14, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, alignItems: 'center' }}>
          <Text style={{ fontSize: 15, fontFamily: fonts.bodyBold, color: colors.t2 }}>{t('cancel')}</Text>
        </Pressable>
      </SheetUp>
    </KeyboardAvoidingView>
  );
}

// One forward target: 38px avatar, name, and the Send button that flips
// to the sage-tinted Sent state once this target has received the message.
function ForwardRow({
  name,
  subtitle,
  sent,
  busy,
  onSend,
}: {
  name: string;
  subtitle?: string;
  sent: boolean;
  busy: boolean;
  onSend: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 20 }}>
      <Avatar name={name} size={38} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 14.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{name}</Text>
        {subtitle ? <Text style={{ fontSize: 12, color: colors.t3, fontFamily: fonts.body }}>{subtitle}</Text> : null}
      </View>
      <PressableScale
        onPress={onSend}
        disabled={busy || sent}
        accessibilityLabel={sent ? t('app_sent_to', { name }) : t('app_send_to', { name })}
        style={{
          paddingVertical: 7,
          paddingHorizontal: 15,
          borderRadius: 10,
          backgroundColor: sent ? colors.sageDim : colors.sage,
          borderWidth: 1,
          borderColor: sent ? 'rgba(168,198,160,0.45)' : colors.sage,
          opacity: busy ? 0.5 : 1,
        }}
      >
        <Text style={{ fontSize: 12.5, fontFamily: fonts.bodyBold, color: sent ? colors.sage : colors.bg }}>
          {sent ? t('fwd_sent') : t('fwd_send')}
        </Text>
      </PressableScale>
    </View>
  );
}
