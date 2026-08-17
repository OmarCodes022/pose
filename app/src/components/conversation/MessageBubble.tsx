import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import type { ConversationMessage } from '../../api/conversationDetail';
import { colors, em, fonts, radius, shadows } from '../../theme';
import { CallLogCard, callDirectionFor } from './CallLogCard';
import { DocCard } from './DocCard';
import { LocationCard } from './LocationCard';
import { BUBBLE, bubbleLabel, formatMessageTime, isRTLText, messagePreview, metaWidth, quoteMeta, statusTicks } from './meta';
import { PHOTO_HEIGHT, PhotoMessage, PhotoPlaceholder } from './PhotoMessage';
import { VoiceNote } from './VoiceNote';

// One thread bubble, ported value-for-value from the prototype's message
// map: author label, quote block, kind-specific body, the overlapping
// reaction chip, then time + edited marker + delivery ticks. Long-press
// opens the actions sheet. A deleted message renders as the dashed italic
// tombstone with no label/reactions/ticks.

export interface MessageBubbleProps {
  message: ConversationMessage;
  quoted?: ConversationMessage;
  customerName?: string;
  /** Session-local edit marker (the API does not return the edited flag). */
  edited?: boolean;
  /** False suppresses the author label (same-sender run dedup). Default true. */
  showLabel?: boolean;
  onOpenMenu: (message: ConversationMessage) => void;
}

// Bubble padding varies by content: text 10/13, photo 4, doc/audio 7/9. The
// non-photo media (audio / document / location / not-yet-loaded image) carry a
// deeper bottom pad so the inline meta tucked at the bottom-right clears the body.
function paddingFor(message: ConversationMessage, deleted: boolean) {
  if (deleted || message.kind === 'text' || message.kind === 'system') return { paddingVertical: 10, paddingHorizontal: 13 };
  if (message.kind === 'image' && message.media_url) return { padding: 4 };
  if (message.kind === 'location') return { padding: 4, paddingBottom: 20 };
  return { paddingVertical: 7, paddingHorizontal: 9, paddingBottom: 20 };
}

export function MessageBubble({ message, quoted, customerName, edited, showLabel = true, onOpenMenu }: MessageBubbleProps) {
  const { t } = useTranslation();
  const callDirection = message.kind === 'system' ? callDirectionFor(message.content) : null;
  if (callDirection) return <CallLogCard direction={callDirection} sentAt={message.sent_at} />;

  const b = BUBBLE[message.author];
  const label = bubbleLabel(message.author);
  const outgoing = b.align === 'flex-end';
  const isOwn = message.author !== 'customer';
  const deleted = !!message.deleted_at;
  // RTL scripts (Arabic, Hebrew...) flip which side of the last line carries
  // the trailing blank run the spacer below reserves - see MessageContent -
  // so the inline meta overlay has to move to that same side or it lands on
  // top of the text instead of the gap left for it.
  const rtl = !deleted && message.kind === 'text' && isRTLText(message.content);
  const ticks = statusTicks(message);
  const bubbleRadius = {
    borderTopLeftRadius: radius.bubble,
    borderTopRightRadius: radius.bubble,
    borderBottomRightRadius: outgoing ? radius.tail : radius.bubble,
    borderBottomLeftRadius: outgoing ? radius.bubble : radius.tail,
  } as const;

  // Time + delivery ticks render INSIDE every bubble, bottom-right. Text and
  // the deleted tombstone sit on the last line behind a transparent spacer so
  // wrapping text flows around them; a photo overlays its meta on the image
  // behind a dark scrim; the other media (audio / document / location) tuck it
  // into the bubble's bottom padding. (FEATURES_HANDOFF §1.)
  const isPhoto = !deleted && message.kind === 'image' && !!message.media_url;
  const time = formatMessageTime(message.sent_at);
  const showTicks = isOwn && !deleted;
  const showEdited = !!edited && !deleted;
  const spacerWidth = metaWidth(time, showTicks, showEdited, t('edited'));
  // On-bubble own meta is the light wash; incoming and the (transparent)
  // tombstone use --t3; a photo's meta rides a light tint over the scrim.
  // `fontStyle:'normal'` keeps the deleted-italic bubble from tilting the time.
  const inlineTimeColor = deleted || !isOwn ? colors.t3 : 'rgba(240,232,214,0.5)';
  const renderMeta = (timeColor: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Text style={{ fontSize: 10, fontStyle: 'normal', color: timeColor, fontFamily: fonts.body, fontVariant: ['tabular-nums'] }}>{time}</Text>
      {showEdited && <Text style={{ fontSize: 10, fontStyle: 'normal', color: timeColor, fontFamily: fonts.body }}>· {t('edited')}</Text>}
      {showTicks &&
        (ticks.failed ? (
          <Text style={{ fontSize: 10, fontStyle: 'normal', fontFamily: fonts.bodyBold, color: ticks.color }}>{ticks.text}</Text>
        ) : (
          <Text style={{ fontSize: 11, fontStyle: 'normal', fontFamily: fonts.bodyBold, letterSpacing: -1.5, lineHeight: 11, color: ticks.color }}>{ticks.text}</Text>
        ))}
    </View>
  );

  return (
    <View style={{ alignSelf: b.align, maxWidth: '83%', gap: 3 }}>
      {label && !deleted && showLabel && (
        <Text
          style={{
            fontSize: 10,
            fontFamily: fonts.bodyBold,
            letterSpacing: em(10, 0.06),
            textTransform: 'uppercase',
            color: b.labelColor,
            alignSelf: 'flex-end',
          }}
        >
          {label}
        </Text>
      )}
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
          paddingFor(message, deleted),
          bubbleRadius,
        ]}
      >
        {deleted ? (
          <Text style={{ fontSize: 14.5, lineHeight: 21, fontStyle: 'italic', color: colors.t3, fontFamily: fonts.body }}>
            {t('msg_deleted')}
            <View style={{ width: spacerWidth, height: 1 }} />
          </Text>
        ) : (
          <>
            {quoted && <QuotedSnippet message={quoted} customerName={customerName} />}
            <MessageContent message={message} spacerWidth={spacerWidth} rtl={rtl} />
          </>
        )}
        {isPhoto ? (
          // Overlaid on the photo, bottom-right, behind a rounded dark scrim so
          // it reads over any image. The wrapper tracks the image's exact box
          // and lets taps through to the lightbox.
          <View pointerEvents="none" style={{ position: 'absolute', top: 4, left: 4, right: 4, height: PHOTO_HEIGHT, alignItems: 'flex-end', justifyContent: 'flex-end', padding: 6 }}>
            <View testID={`meta-inline-${message.message_id}`} style={{ backgroundColor: 'rgba(0,0,0,0.35)', paddingVertical: 2, paddingHorizontal: 6, borderRadius: 8 }}>
              {renderMeta('rgba(255,255,255,0.9)')}
            </View>
          </View>
        ) : (
          <View
            testID={`meta-inline-${message.message_id}`}
            style={{ position: 'absolute', bottom: 7, ...(rtl ? { left: 12 } : { right: 12 }) }}
          >
            {renderMeta(inlineTimeColor)}
          </View>
        )}
      </Pressable>
      {!deleted && <ReactionChips reactions={message.reactions} align={b.align} />}
    </View>
  );
}

// The quoted-reply block at the top of a bubble: a 3px left border in the
// quoted author's colour over a faint --tx wash, squared on the left.
export function QuotedSnippet({ message, customerName }: { message: ConversationMessage; customerName?: string }) {
  const q = quoteMeta(message, customerName);
  return (
    <View
      style={{
        borderLeftWidth: 3,
        borderLeftColor: q.color,
        backgroundColor: 'rgba(240,232,214,0.045)',
        borderTopRightRadius: 4,
        borderBottomRightRadius: 4,
        paddingVertical: 2,
        paddingLeft: 9,
        marginBottom: 6,
      }}
    >
      <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, color: q.color }}>{q.label}</Text>
      <Text numberOfLines={1} style={{ fontSize: 12.5, color: colors.t2, lineHeight: 16, marginTop: 1, fontFamily: fonts.body }}>
        {messagePreview(message)}
      </Text>
    </View>
  );
}

// Reaction chips overlapping the bubble's bottom edge (margin-top -10,
// chip shadow). Identical emoji are grouped with a count.
export function ReactionChips({ reactions, align }: { reactions: ConversationMessage['reactions']; align: 'flex-start' | 'flex-end' }) {
  if (!reactions || reactions.length === 0) return null;
  const counts = new Map<string, number>();
  for (const r of reactions) counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);
  return (
    <View style={{ flexDirection: 'row', gap: 4, alignSelf: align, marginTop: -10, marginBottom: -1, zIndex: 2 }}>
      {[...counts.entries()].map(([emoji, count]) => (
        <View
          key={emoji}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 2,
            backgroundColor: colors.s2,
            borderWidth: 1,
            borderColor: colors.line2,
            borderRadius: radius.chip,
            paddingHorizontal: 6,
            boxShadow: shadows.chip,
          }}
        >
          <Text style={{ fontSize: 13, lineHeight: 23 }}>{emoji}</Text>
          {count > 1 && <Text style={{ fontSize: 10, fontFamily: fonts.bodyBold, color: colors.t3 }}>{count}</Text>}
        </View>
      ))}
    </View>
  );
}

// Kind-specific bubble body. Media whose file is not ready yet (media_url
// null while presigning) degrades to a labelled placeholder. `spacerWidth`
// reserves last-line room for the inline meta on a text bubble; `rtl` flags
// Arabic/Hebrew content so it renders right-to-left instead of the default
// (wrong-way) LTR layout.
function MessageContent({ message, spacerWidth, rtl }: { message: ConversationMessage; spacerWidth?: number; rtl?: boolean }) {
  const { t } = useTranslation();
  if (message.kind === 'image') {
    if (!message.media_url) return <PhotoPlaceholder caption={message.content} />;
    return <PhotoMessage url={message.media_url} caption={message.content} />;
  }
  if (message.kind === 'audio') {
    if (!message.media_url) return <MediaPlaceholder label={`🎤 ${t('app_voice_note')}`} caption={message.content} />;
    return <VoiceNote url={message.media_url} author={message.author} />;
  }
  if (message.kind === 'document') {
    return <DocCard name={message.content || t('att_doc')} url={message.media_url} />;
  }
  if (message.kind === 'location') {
    return <LocationCard content={message.content} />;
  }
  const text = message.kind === 'text' ? (message.content ?? '') : `[${message.kind} attachment]`;
  return (
    <Text
      style={{
        fontSize: 14.5,
        color: colors.tx,
        fontFamily: fonts.body,
        lineHeight: 21,
        writingDirection: rtl ? 'rtl' : 'auto',
        textAlign: rtl ? 'right' : 'auto',
      }}
    >
      {text}
      {spacerWidth ? <View style={{ width: spacerWidth, height: 1 }} /> : null}
    </Text>
  );
}

// A labelled stand-in for a media message whose file isn't available yet.
export function MediaPlaceholder({ label, caption }: { label: string; caption: string | null }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ fontSize: 14.5, color: colors.t2, fontFamily: fonts.bodySemibold }}>{label}</Text>
      {caption ? <Text style={{ fontSize: 14, color: colors.tx, fontFamily: fonts.body, lineHeight: 20 }}>{caption}</Text> : null}
    </View>
  );
}
