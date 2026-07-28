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

// Inbox preview label keys for a non-text last message.
const MEDIA_PREVIEW: Record<'image' | 'audio' | 'document' | 'location', { icon: string; key: string }> = {
  image: { icon: '📷', key: 'att_photo' },
  audio: { icon: '🎤', key: 'app_voice_note' },
  document: { icon: '📄', key: 'att_doc' },
  location: { icon: '📍', key: 'att_loc' },
};

// The list-preview text for a conversation row. When the last message is a
// known non-text kind we show a labelled preview ("📷 Photo", …). The
// backend /conversations summary does NOT yet return the last message's
// kind, so `last_message_kind` is usually absent; when it is, a non-text
// message with no caption falls back to a generic "📎 Attachment" rather
// than a blank row.
export function lastMessagePreview(c: ConversationSummary): string {
  const preview = c.last_message_preview?.trim();
  if (preview) return preview;
  const kind: MessageKind | null | undefined = c.last_message_kind;
  if (kind && kind in MEDIA_PREVIEW) {
    const media = MEDIA_PREVIEW[kind as keyof typeof MEDIA_PREVIEW];
    return `${media.icon} ${i18n.t(media.key)}`;
  }
  if (kind === 'text' || kind === 'system') return '';
  return `📎 ${i18n.t('app_attachment')}`;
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
  const name = item.customer_name ?? t('app_unknown');
  const showBadge = unreadOn && item.unread_count > 0;
  const showDot = unreadOn && item.unread_count === 0;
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
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>
              {lastMessagePreview(item)}
            </Text>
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
