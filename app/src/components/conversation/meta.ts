import type { ConversationMessage } from '../../api/conversationDetail';
import { colors } from '../../theme';

// Shared conversation-thread facts, ported 1:1 from the posé prototype's
// renderVals(). Every colour/copy decision the bubbles, dividers, quote
// blocks and composer share lives here so the pieces cannot drift apart.

// L_EN strings used across the thread (verbatim from the prototype).
export const THREAD_COPY = {
  msg_deleted: 'You deleted this message',
  edited: 'edited',
  new_msgs: (n: number) => `${n} new messages`,
  new_msg_one: '1 new message',
  today: 'Today',
  yesterday: 'Yesterday',
  call_missed: 'Missed call',
  call_incoming: 'Incoming call',
  call_outgoing: 'Outgoing call',
} as const;

// Author -> bubble treatment (design: renderVals c[] tuple). Customer sits
// left on --s1; the two "our side" authors sit right, tinted sage (AI) or
// clay (you), each with an uppercase label above the bubble.
export const BUBBLE: Record<
  ConversationMessage['author'],
  { align: 'flex-start' | 'flex-end'; bg: string; border: string; label: string | null; labelColor: string }
> = {
  customer: { align: 'flex-start', bg: colors.s1, border: colors.line, label: null, labelColor: colors.t3 },
  agent: { align: 'flex-end', bg: colors.sageDim, border: 'rgba(168,198,160,0.32)', label: 'posé AI', labelColor: colors.sage },
  provider: { align: 'flex-end', bg: colors.clayDim, border: 'rgba(221,165,136,0.32)', label: 'You', labelColor: colors.clay },
};

export function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

// A message's calendar day, keyed for grouping.
export function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

// The date-divider label: Today / Yesterday / weekday name (design:
// dayLabel(off)). Older than a week falls back to DD-MM, a case the
// prototype's fixture never reaches but real threads do.
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(today) - startOf(d)) / 86400000);
  if (diffDays === 0) return THREAD_COPY.today;
  if (diffDays === 1) return THREAD_COPY.yesterday;
  if (diffDays > 1 && diffDays < 7) return WEEKDAYS[d.getDay()];
  return `${d.getDate().toString().padStart(2, '0')}-${(d.getMonth() + 1).toString().padStart(2, '0')}`;
}

// Where the unread divider sits: before the Nth-from-last INBOUND message
// (outgoing ones never count). The prototype only shows the divider when
// there are at least `unread` inbound messages (custIdxs.length>=conv.unread),
// so fewer inbound rows than the badge count means no divider at all.
export function firstUnreadMessageId(messages: ConversationMessage[], unreadCount: number): string | null {
  if (unreadCount <= 0) return null;
  const inbound = messages.filter((m) => m.author === 'customer');
  if (inbound.length < unreadCount) return null;
  return inbound[inbound.length - unreadCount]?.message_id ?? null;
}

// A one-line summary of a message, used by the reply-quote preview and the
// in-bubble quoted snippet.
export function messagePreview(m: ConversationMessage): string {
  if (m.deleted_at) return THREAD_COPY.msg_deleted;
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
      return m.content === 'missed_call' ? THREAD_COPY.call_missed : 'System message';
    default:
      return m.content ?? '';
  }
}

// Who a quoted message is from and the colour its 3px quote border takes
// (design: qmetaOf - customer quotes are blue and labelled with the name,
// the AI sage, you clay).
export function quoteMeta(m: ConversationMessage, customerName?: string): { label: string; color: string } {
  if (m.author === 'customer') return { label: customerName || 'Customer', color: colors.blue };
  if (m.author === 'agent') return { label: 'posé AI', color: colors.sage };
  return { label: 'You', color: colors.clay };
}

// Per-message delivery ticks from `status`: ✓ sent, ✓✓ delivered (t3),
// ✓✓ read (sage), failed flagged. Falls back to the WhatsApp-confirmed
// heuristic for messages predating the status column (status null).
export function statusTicks(m: ConversationMessage): { text: string; color: string } {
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

// The 22-bar waveform every voice-note/recording view draws (design: WAVE).
export const WAVE = [6, 10, 15, 8, 12, 17, 9, 7, 13, 18, 10, 6, 14, 8, 11, 16, 7, 10, 5, 9, 13, 7] as const;

// Seconds -> m:ss (recording timer + voice-note duration).
export function formatSeconds(total: number): string {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
