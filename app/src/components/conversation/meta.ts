import type { ConversationMessage } from '../../api/conversationDetail';
import i18n from '../../i18n';
import { colors } from '../../theme';

// Shared conversation-thread facts, ported 1:1 from the posé prototype's
// renderVals(). Every colour/copy decision the bubbles, dividers, quote
// blocks and composer share lives here so the pieces cannot drift apart.
// Copy resolves through i18n at call time; the components that render these
// values re-render on language change via their own useTranslation() hooks.

// Author -> bubble treatment (design: renderVals c[] tuple). Customer sits
// left on --s1; the two "our side" authors sit right, tinted sage (AI) or
// clay (you), each with an uppercase label above the bubble.
export const BUBBLE: Record<
  ConversationMessage['author'],
  { align: 'flex-start' | 'flex-end'; bg: string; border: string; labelColor: string }
> = {
  customer: { align: 'flex-start', bg: colors.s1, border: colors.line, labelColor: colors.t3 },
  agent: { align: 'flex-end', bg: colors.sageDim, border: 'rgba(168,198,160,0.32)', labelColor: colors.sage },
  provider: { align: 'flex-end', bg: colors.clayDim, border: 'rgba(221,165,136,0.32)', labelColor: colors.clay },
};

// The uppercase author label above a bubble. "posé AI" is the product name
// and stays as-is in every locale (the prototype hardcodes it verbatim in
// all five languages); the provider label localizes.
export function bubbleLabel(author: ConversationMessage['author']): string | null {
  if (author === 'agent') return 'posé AI';
  if (author === 'provider') return i18n.t('app_you');
  return null;
}

export function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

// Weekday name keys in Date#getDay() order (Sunday-first); the values are
// the design's wd_mon..wd_sun strings, so weekday labels localize with the
// current i18n language and stay byte-exact with the prototype copy.
export const WEEKDAY_KEYS = ['wd_sun', 'wd_mon', 'wd_tue', 'wd_wed', 'wd_thu', 'wd_fri', 'wd_sat'] as const;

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
  if (diffDays === 0) return i18n.t('today');
  if (diffDays === 1) return i18n.t('yesterday');
  if (diffDays > 1 && diffDays < 7) return i18n.t(WEEKDAY_KEYS[d.getDay()]);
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
  if (m.deleted_at) return i18n.t('msg_deleted');
  switch (m.kind) {
    case 'image':
      return m.content || i18n.t('att_photo');
    case 'audio':
      return i18n.t('app_voice_note');
    case 'document':
      return m.content || i18n.t('att_doc');
    case 'location':
      return i18n.t('att_loc');
    case 'system':
      return m.content === 'missed_call' ? i18n.t('call_missed') : i18n.t('app_system_message');
    default:
      return m.content ?? '';
  }
}

// Who a quoted message is from and the colour its 3px quote border takes
// (design: qmetaOf - customer quotes are blue and labelled with the name,
// the AI sage, you clay).
export function quoteMeta(m: ConversationMessage, customerName?: string): { label: string; color: string } {
  if (m.author === 'customer') return { label: customerName || i18n.t('app_customer'), color: colors.blue };
  if (m.author === 'agent') return { label: 'posé AI', color: colors.sage };
  return { label: i18n.t('app_you'), color: colors.clay };
}

// Per-message delivery ticks from `status`: ✓ sent, ✓✓ delivered (t3),
// ✓✓ read (sage), failed flagged (the `failed` marker carries the meaning
// so renderers never compare localized text). Falls back to the
// WhatsApp-confirmed heuristic for messages predating the status column.
export function statusTicks(m: ConversationMessage): { text: string; color: string; failed?: true } {
  switch (m.status) {
    case 'failed':
      return { text: i18n.t('app_failed'), color: colors.danger, failed: true };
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

// Where a message's time + delivery ticks render. Every rendered bubble now
// carries its meta INSIDE it, bottom-right: text and the deleted tombstone on
// the last line (behind a transparent spacer so wrapping text flows around
// them), photos overlaid on the image behind a dark scrim, and the other media
// (audio / document / location) tucked into the bubble's bottom padding.
// Call-log rows return before a bubble is built, so they never reach here.
export function inlineMeta(m: ConversationMessage, deleted: boolean): boolean {
  return true;
}

// The old "meta in a row BELOW the bubble" placement, now effectively unused
// (every bubble is inline). Kept exported as the inverse of inlineMeta.

export function outerMeta(m: ConversationMessage, deleted: boolean): boolean {
  return !inlineMeta(m, deleted);
}

// Width (px) of the transparent inline spacer appended to an inline-meta
// bubble's last line, so wrapping text flows around the absolutely-positioned
// meta instead of under it. Ported verbatim from renderVals(): ~5.6px per time
// char, +15 when ticks show, +the edited marker (~5.4px/char + 7) when edited,
// +10 slack. Locale-sensitive via the passed-in edited label.
export function metaWidth(time: string, hasStatus: boolean, isEdited: boolean, editedLabel: string): number {
  return Math.round(time.length * 5.6 + (hasStatus ? 15 : 0) + (isEdited ? editedLabel.length * 5.4 + 7 : 0) + 10);
}

// Whether a string's DOMINANT script is right-to-left. Message content is
// free-form customer/provider text in any language, independent of the app's
// own (LTR-only) UI locale, so direction is judged from the text itself.
//
// A plain "any RTL char present" test is not robust enough for real chat
// text (issue #2): the eastern Arabic-Indic DIGITS (U+0660-0669 and
// U+06F0-06F9) live inside the Arabic block, so a phone number typed in those
// digits - or a mostly-Latin line carrying a single Arabic word - would
// wrongly flip the whole bubble RTL. Instead we COUNT strong-directional
// letters and let the majority win: bidi-weak characters (digits, punctuation,
// whitespace, emoji, symbols) carry no direction and are ignored, so a line
// reads RTL only when RTL letters actually outnumber LTR ones. This keeps a
// line that is mostly RTL but starts with an LTR char RTL, while leaving
// "mostly Latin + one Arabic word" - and digit/emoji/punctuation-only strings
// - LTR.
//
// RTL letters: Hebrew, Arabic (minus the two digit runs), Syriac, Thaana,
// N'Ko, Samaritan/Mandaic/Arabic-Extended, and the Hebrew/Arabic presentation
// forms. LTR letters: Latin (+ its extensions), Greek, Cyrillic, CJK, kana and
// Hangul - covering the app's own locales (en/fr/es/pt/ru) and its customers.
const RTL_LETTER = /[\u0590-\u065F\u066A-\u06EF\u06FA-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/g;
const LTR_LETTER = /[A-Za-z\u00C0-\u024F\u0370-\u052F\u1E00-\u1EFF\u1100-\u11FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/g;

export function isRTLText(text: string | null | undefined): boolean {
  if (!text) return false;
  const rtl = (text.match(RTL_LETTER) || []).length;
  if (rtl === 0) return false;
  const ltr = (text.match(LTR_LETTER) || []).length;
  return rtl > ltr;
}

// The 22-bar waveform every voice-note/recording view draws (design: WAVE).
export const WAVE = [6, 10, 15, 8, 12, 17, 9, 7, 13, 18, 10, 6, 14, 8, 11, 16, 7, 10, 5, 9, 13, 7] as const;

// Seconds -> m:ss (recording timer + voice-note duration).
export function formatSeconds(total: number): string {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
