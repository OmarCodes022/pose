import type { ConversationMessage } from '../../api/conversationDetail';
import { colors } from '../../theme';
import { dayKey, dayLabel, firstUnreadMessageId, formatSeconds, inlineMeta, isRTLText, messagePreview, outerMeta, quoteMeta, statusTicks, WAVE } from './meta';

function msg(overrides: Partial<ConversationMessage>): ConversationMessage {
  return {
    message_id: 'm1',
    author: 'customer',
    kind: 'text',
    content: 'salut',
    sent_at: '2026-01-01T10:00:00Z',
    wa_message_id: 'wa1',
    deleted_at: null,
    media_url: null,
    status: null,
    quoted_wa_message_id: null,
    reactions: [],
    ...overrides,
  };
}

describe('dayKey / dayLabel', () => {
  it('groups by calendar day and labels Today / Yesterday / weekday / DD-MM', () => {
    const now = new Date();
    expect(dayLabel(now.toISOString())).toBe('Today');
    const yesterday = new Date(now.getTime() - 86400000);
    expect(dayLabel(yesterday.toISOString())).toBe('Yesterday');
    const threeDays = new Date(now.getTime() - 3 * 86400000);
    expect(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']).toContain(dayLabel(threeDays.toISOString()));
    expect(dayLabel('2020-03-10T09:00:00Z')).toMatch(/^\d{2}-\d{2}$/);
    // Grouping is by LOCAL calendar day; use zoneless stamps to stay stable.
    expect(dayKey('2020-03-10T09:00:00')).toBe(dayKey('2020-03-10T13:00:00'));
    expect(dayKey('2020-03-10T09:00:00')).not.toBe(dayKey('2020-03-11T09:00:00'));
  });

  it('returns empty strings for invalid dates', () => {
    expect(dayLabel('nope')).toBe('');
    expect(dayKey('nope')).toBe('');
  });
});

describe('firstUnreadMessageId', () => {
  const thread = [
    msg({ message_id: 'm1', author: 'customer' }),
    msg({ message_id: 'm2', author: 'agent' }),
    msg({ message_id: 'm3', author: 'customer' }),
    msg({ message_id: 'm4', author: 'customer' }),
  ];

  it('anchors on the Nth-from-last inbound message, never counting outgoing', () => {
    expect(firstUnreadMessageId(thread, 2)).toBe('m3');
    expect(firstUnreadMessageId(thread, 1)).toBe('m4');
    expect(firstUnreadMessageId(thread, 3)).toBe('m1');
  });

  it('returns null for zero unread or when inbound messages are fewer than the count', () => {
    expect(firstUnreadMessageId(thread, 0)).toBeNull();
    expect(firstUnreadMessageId(thread, 4)).toBeNull();
    expect(firstUnreadMessageId([], 2)).toBeNull();
  });
});

describe('quoteMeta', () => {
  it('colours quotes by author: customer blue with their name, AI sage, you clay', () => {
    expect(quoteMeta(msg({ author: 'customer' }), 'Jamal B.')).toEqual({ label: 'Jamal B.', color: colors.blue });
    expect(quoteMeta(msg({ author: 'customer' }))).toEqual({ label: 'Customer', color: colors.blue });
    expect(quoteMeta(msg({ author: 'agent' }))).toEqual({ label: 'posé AI', color: colors.sage });
    expect(quoteMeta(msg({ author: 'provider' }))).toEqual({ label: 'You', color: colors.clay });
  });
});

describe('messagePreview', () => {
  it('summarises each kind and the deleted tombstone', () => {
    expect(messagePreview(msg({ kind: 'text', content: 'hello' }))).toBe('hello');
    expect(messagePreview(msg({ kind: 'image', content: null }))).toBe('Photo');
    expect(messagePreview(msg({ kind: 'audio' }))).toBe('Voice note');
    expect(messagePreview(msg({ kind: 'document', content: 'a.pdf' }))).toBe('a.pdf');
    expect(messagePreview(msg({ kind: 'location' }))).toBe('Location');
    expect(messagePreview(msg({ kind: 'system', content: 'missed_call' }))).toBe('Missed call');
    expect(messagePreview(msg({ deleted_at: '2026-01-01T10:05:00Z' }))).toBe('You deleted this message');
  });
});

describe('statusTicks', () => {
  it('maps sent/delivered/read/failed and falls back on wa_message_id', () => {
    expect(statusTicks(msg({ status: 'sent' }))).toEqual({ text: '✓', color: colors.t3 });
    expect(statusTicks(msg({ status: 'delivered' }))).toEqual({ text: '✓✓', color: colors.t3 });
    expect(statusTicks(msg({ status: 'read' }))).toEqual({ text: '✓✓', color: colors.sage });
    expect(statusTicks(msg({ status: 'failed' }))).toEqual({ text: 'Failed', color: colors.danger, failed: true });
    expect(statusTicks(msg({ status: null, wa_message_id: 'wa1' }))).toEqual({ text: '✓✓', color: colors.t3 });
    expect(statusTicks(msg({ status: null, wa_message_id: null }))).toEqual({ text: '✓', color: colors.t3 });
  });
});

describe('inlineMeta / outerMeta', () => {
  it('places meta inline for every rendered bubble kind (and the tombstone), never outer', () => {
    for (const kind of ['text', 'image', 'audio', 'document', 'location'] as const) {
      expect(inlineMeta(msg({ kind }), false)).toBe(true);
      expect(outerMeta(msg({ kind }), false)).toBe(false);
    }
    expect(inlineMeta(msg({ kind: 'text', content: null }), false)).toBe(true);
    expect(inlineMeta(msg({ deleted_at: '2026-01-01T10:05:00Z' }), true)).toBe(true);
  });
});

describe('isRTLText', () => {
  it('detects Arabic and Hebrew content as right-to-left', () => {
    expect(isRTLText('مرحبا، هل يمكنني الحجز غدا؟')).toBe(true);
    expect(isRTLText('שלום, אני רוצה לקבוע תור')).toBe(true);
    // A message that mixes RTL script with Latin/digits is still RTL overall.
    expect(isRTLText('موعد الساعة 3 من فضلك')).toBe(true);
  });

  it('leaves Latin-script content, empty and missing text as not RTL', () => {
    expect(isRTLText('Bonjour, je voudrais un rendez-vous')).toBe(false);
    expect(isRTLText('Hello there')).toBe(false);
    expect(isRTLText('')).toBe(false);
    expect(isRTLText(null)).toBe(false);
    expect(isRTLText(undefined)).toBe(false);
  });

  // #2 robustness: the direction is decided by the DOMINANT script, so a
  // single foreign word (or bidi-weak digits/emoji/punctuation) can't flip a
  // line the wrong way.
  it('judges mixed lines by the dominant script and ignores bidi-weak content', () => {
    // Mostly Arabic but opening with an LTR token: still RTL.
    expect(isRTLText('OK مرحبا هل يمكنني الحجز غدا من فضلك')).toBe(true);
    // Mostly Latin with one Arabic word: stays LTR (one word must not flip it).
    expect(isRTLText('The Arabic word مرحبا means hello everyone')).toBe(false);
    // Eastern Arabic-Indic digits are bidi-weak NUMBERS, not RTL letters, so a
    // phone number typed in them must not force RTL (the presence-test bug).
    expect(isRTLText('٠٥٥١٢٣٤٥٦٧')).toBe(false);
    // Emoji / punctuation / ASCII-number-only carry no direction -> LTR.
    expect(isRTLText('😀🎉👍')).toBe(false);
    expect(isRTLText('!!!... ??')).toBe(false);
    expect(isRTLText('12345')).toBe(false);
    // A leading-Latin 50/50 line is not dominantly RTL (majority, not
    // first-strong), so it stays LTR.
    expect(isRTLText('hello مرحبا')).toBe(false);
    // Cyrillic (a supported UI locale) counts as LTR, so ru + one Arabic word
    // stays LTR.
    expect(isRTLText('Здравствуйте مرحبا пожалуйста скажите')).toBe(false);
  });
});

describe('formatSeconds / WAVE', () => {
  it('formats m:ss and exposes the 22-bar design waveform', () => {
    expect(formatSeconds(0)).toBe('0:00');
    expect(formatSeconds(7)).toBe('0:07');
    expect(formatSeconds(65)).toBe('1:05');
    expect(WAVE).toHaveLength(22);
  });
});
