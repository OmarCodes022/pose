import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import type { ConversationMessage } from '../../api/conversationDetail';
import { colors, em, fonts, radius, shadows } from '../../theme';
import { CallLogCard, callDirectionFor } from './CallLogCard';
import { DocCard } from './DocCard';
import { LocationCard } from './LocationCard';
import { BUBBLE, bubbleLabel, formatMessageTime, messagePreview, quoteMeta, statusTicks } from './meta';
import { PhotoMessage, PhotoPlaceholder } from './PhotoMessage';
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
  onOpenMenu: (message: ConversationMessage) => void;
}

// Bubble padding varies by content: text 10/13, media 4, doc/audio 7/9.
function paddingFor(message: ConversationMessage, deleted: boolean) {
  if (deleted || message.kind === 'text' || message.kind === 'system') return { paddingVertical: 10, paddingHorizontal: 13 };
  if (message.kind === 'location' || (message.kind === 'image' && message.media_url)) return { padding: 4 };
  return { paddingVertical: 7, paddingHorizontal: 9 };
}

export function MessageBubble({ message, quoted, customerName, edited, onOpenMenu }: MessageBubbleProps) {
  const { t } = useTranslation();
  const callDirection = message.kind === 'system' ? callDirectionFor(message.content) : null;
  if (callDirection) return <CallLogCard direction={callDirection} sentAt={message.sent_at} />;

  const b = BUBBLE[message.author];
  const label = bubbleLabel(message.author);
  const outgoing = b.align === 'flex-end';
  const isOwn = message.author !== 'customer';
  const deleted = !!message.deleted_at;
  const ticks = statusTicks(message);
  const bubbleRadius = {
    borderTopLeftRadius: radius.bubble,
    borderTopRightRadius: radius.bubble,
    borderBottomRightRadius: outgoing ? radius.tail : radius.bubble,
    borderBottomLeftRadius: outgoing ? radius.bubble : radius.tail,
  } as const;

  return (
    <View style={{ alignSelf: b.align, maxWidth: '83%', gap: 3 }}>
      {label && !deleted && (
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
          </Text>
        ) : (
          <>
            {quoted && <QuotedSnippet message={quoted} customerName={customerName} />}
            <MessageContent message={message} />
          </>
        )}
      </Pressable>
      {!deleted && <ReactionChips reactions={message.reactions} align={b.align} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: b.align }}>
        <Text style={{ fontSize: 10, color: colors.t3, fontFamily: fonts.body }}>{formatMessageTime(message.sent_at)}</Text>
        {edited && !deleted && <Text style={{ fontSize: 10, color: colors.t3, fontFamily: fonts.body }}>· {t('edited')}</Text>}
        {isOwn && !deleted && (
          ticks.failed ? (
            <Text style={{ fontSize: 10, fontFamily: fonts.bodyBold, color: ticks.color, marginLeft: 1 }}>{ticks.text}</Text>
          ) : (
            <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: -1.5, color: ticks.color, lineHeight: 11, marginLeft: 1 }}>
              {ticks.text}
            </Text>
          )
        )}
      </View>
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
// null while presigning) degrades to a labelled placeholder.
function MessageContent({ message }: { message: ConversationMessage }) {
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
  return <Text style={{ fontSize: 14.5, color: colors.tx, fontFamily: fonts.body, lineHeight: 21 }}>{text}</Text>;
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
