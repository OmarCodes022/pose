import { useTranslation } from 'react-i18next';
import { Animated, Pressable, Text, View } from 'react-native';
import type { AiStatus, ConversationSummary, MessageKind } from '../api/conversations';
import i18n from '../i18n';
import { colors, em, fonts, radius } from '../theme';
import { usePressScale } from './anim';
import { Avatar } from './Avatar';
import { Badge } from './Badge';
import { WhatsAppGlyph } from './Glyphs';
import { MuteGlyph, PinGlyph } from './InboxGlyphs';

// One posé inbox conversation row: 47px tinted avatar with the AI-status
// dot, name + relative time, preview + trailing badges (pin marker, mute
// icon, APPROVE tag, unread count - greyed to s2 when muted - or the sage
// manual-unread dot), and the amber left edge when the row needs the
// provider. Every value is from the prototype's conversation-row markup;
// copy resolves through i18n (the component re-renders on language change
// via useTranslation).

// Monday-first weekday name keys, exactly the prototype's relTime dayNames
// ([L.wd_mon..L.wd_sun]).
const WEEKDAY_KEYS_MON_FIRST = ['wd_mon', 'wd_tue', 'wd_wed', 'wd_thu', 'wd_fri', 'wd_sat', 'wd_sun'] as const;

const AI_STATUS_COLOR: Record<AiStatus, string> = {
  auto: colors.sage,
  paused: colors.amber,
  manual: colors.blue,
};

// Relative row time, mirroring the prototype's relTime(): minutes then
// hours for today (L.rel_now/rel_min/rel_hour), "Yesterday" for the
// previous calendar day, and the weekday name beyond that. Derived from
// the thread's last message timestamp (`last_message_at` IS that timestamp
// server-side), so the row and the thread can never disagree.
export function relativeRowTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '';
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((dayStart(now) - dayStart(then)) / 86400000);
  if (dayDiff <= 0) {
    const diffMin = Math.floor((now.getTime() - then.getTime()) / 60000);
    if (diffMin < 1) return i18n.t('rel_now');
    if (diffMin < 60) return `${diffMin} ${i18n.t('rel_min')}`;
    return `${Math.max(1, Math.round(diffMin / 60))} ${i18n.t('rel_hour')}`;
  }
  if (dayDiff === 1) return i18n.t('yesterday');
  return i18n.t(WEEKDAY_KEYS_MON_FIRST[(then.getDay() + 6) % 7]);
}

// Inbox preview label keys for a non-text last message. Clean text, no
// emoji: the caption/filename in last_message_preview wins when present,
// otherwise we show the localized kind label ("Photo" / "Voice note" / …).
const MEDIA_PREVIEW: Record<'image' | 'audio' | 'document' | 'location', string> = {
  image: 'att_photo',
  audio: 'app_voice_note',
  document: 'att_doc',
  location: 'att_loc',
};

// Seconds -> "m:ss" for a voice-note last-message preview (7 -> "0:07",
// 75 -> "1:15"). Mirrors the thread's formatSeconds so the row and the
// bubble read a duration the same way.
function formatDuration(total: number): string {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// The list-preview text for a conversation row. Media enrichment wins first:
// a voice note shows its length ("0:07") from `last_message_duration_sec`,
// and a document shows its `last_message_filename`. Otherwise the
// caption/filename in `last_message_preview` wins, then a known non-text kind
// shows a clean localized label ("Photo" / "Voice note" / "Document" /
// "Location", no emoji). All enrichment fields are optional: when the backend
// omits them the row degrades to the older behaviour, and a non-text message
// with no caption and no known kind falls back to a generic "Attachment"
// rather than a blank row.
export function lastMessagePreview(c: ConversationSummary): string {
  const kind: MessageKind | null | undefined = c.last_message_kind;
  if (kind === 'audio' && typeof c.last_message_duration_sec === 'number' && c.last_message_duration_sec > 0) {
    return formatDuration(c.last_message_duration_sec);
  }
  const filename = c.last_message_filename?.trim();
  if (kind === 'document' && filename) return filename;
  const preview = c.last_message_preview?.trim();
  if (preview) return preview;
  if (kind && kind in MEDIA_PREVIEW) {
    return i18n.t(MEDIA_PREVIEW[kind as keyof typeof MEDIA_PREVIEW]);
  }
  if (kind === 'text' || kind === 'system') return '';
  return i18n.t('app_attachment');
}

// Read-receipt ticks for the row, WhatsApp-style, shown next to the time
// only when my/the AI's message was the last one: ✓ (muted) once sent, ✓✓
// (muted) once delivered, ✓✓ (sage accent) once the customer has read it.
// Mirrors the chat bubble ticks (see conversation/meta.ts statusTicks and
// MessageBubble). Returns null when the last message was inbound or the
// backend has not provided the read-receipt fields, so the row renders no
// ticks at all in those cases.
function seenTicks(c: ConversationSummary): { text: string; color: string } | null {
  if (!c.last_message_from_me) return null;
  switch (c.last_message_status) {
    case 'read':
      return { text: '✓✓', color: colors.sage };
    case 'delivered':
      return { text: '✓✓', color: colors.t3 };
    case 'sent':
      return { text: '✓', color: colors.t3 };
    default:
      return null;
  }
}

export function ConversationRow({
  item,
  aiStatus,
  unreadOn,
  pinned,
  muted,
  needsYou,
  onPress,
}: {
  item: ConversationSummary;
  /** Effective AI status for the dot (the screen forces 'manual' while the AI is blocked). */
  aiStatus: AiStatus;
  /** Effective unread after the mark-read/unread override. */
  unreadOn: boolean;
  pinned: boolean;
  muted: boolean;
  needsYou: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const id = item.conversation_id;
  const name = item.customer_name ?? item.phone_number ?? t('app_unknown');
  const showBadge = unreadOn && item.unread_count > 0;
  const showDot = unreadOn && item.unread_count === 0;
  const ticks = seenTicks(item);
  const press = usePressScale({ scale: 1, opacity: 0.55 });
  return (
    <Pressable onPress={onPress} onPressIn={press.onPressIn} onPressOut={press.onPressOut} testID={`conversation-${id}`}>
      <Animated.View
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 13,
            paddingVertical: 13,
            paddingRight: 20,
            paddingLeft: 18,
            backgroundColor: colors.s0,
            borderLeftWidth: 3,
            borderLeftColor: needsYou ? colors.amber : 'transparent',
          },
          press.style,
        ]}
      >
        <Avatar name={name} statusColor={AI_STATUS_COLOR[aiStatus]} testID={`ai-status-${aiStatus}`} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text
              numberOfLines={1}
              style={{ flex: 1, fontSize: 15.5, fontFamily: fonts.bodySemibold, letterSpacing: em(15.5, 0.01), color: colors.tx }}
            >
              {name}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {pinned && <PinGlyph testID={`pin-marker-${id}`} />}
              {muted && <MuteGlyph testID={`mute-marker-${id}`} />}
              {/* All conversations are WhatsApp today; the SMS chip lands with that channel's backend. */}
              <WhatsAppGlyph />
              <Text style={{ fontSize: 12, color: unreadOn ? colors.tx : colors.t3, fontFamily: unreadOn ? fonts.bodyBold : fonts.bodyMedium }}>
                {relativeRowTime(item.last_message_at)}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
            <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {/* WhatsApp-style: the seen ticks sit inline just before the last-message preview. */}
              {ticks && (
                <Text
                  testID={`seen-ticks-${id}`}
                  style={{ fontSize: 13, fontFamily: fonts.bodyBold, letterSpacing: -1.5, lineHeight: 14, color: ticks.color }}
                >
                  {ticks.text}
                </Text>
              )}
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>
                {lastMessagePreview(item)}
              </Text>
            </View>
            {needsYou && (
              <View style={{ paddingVertical: 3, paddingHorizontal: 7, borderRadius: 7, backgroundColor: colors.amberDim }}>
                <Text
                  style={{
                    fontSize: 10.5,
                    fontFamily: fonts.bodyBold,
                    letterSpacing: em(10.5, 0.04),
                    textTransform: 'uppercase',
                    color: colors.amber,
                  }}
                >
                  {t('needs_approval')}
                </Text>
              </View>
            )}
            {showBadge && (
              <Badge
                testID={`unread-badge-${id}`}
                label={item.unread_count}
                bg={muted ? colors.s2 : colors.sage}
                fg={muted ? colors.t2 : colors.bg}
              />
            )}
            {showDot && (
              <View testID={`unread-dot-${id}`} style={{ width: 9, height: 9, borderRadius: radius.round, backgroundColor: colors.sage }} />
            )}
          </View>
        </View>
      </Animated.View>
    </Pressable>
  );
}
