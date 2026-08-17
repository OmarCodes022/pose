import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Service } from '../../api/services';
import { AnimatedToggle, SheetUp } from '../anim';
import { Avatar } from '../Avatar';
import '../../i18n';
import { colors, em, fonts, label, radius } from '../../theme';

// "Book a session from the chat" (FEATURES_HANDOFF §5): a self-contained
// bottom sheet that overlays the conversation. It manages its own
// selection state and, on confirm, reports the choice via onConfirm - it
// never calls the API. Integration owns createBooking / takeover / toast /
// closing (by flipping `visible`). Chrome (chips, day strip, summary,
// address, send toggle, message card, CTA) is ported verbatim from
// pose-prototype.dc.html (booking-sheet markup ~L1555, logic ~L2924).
//
// Redesign issue #7: the prototype's time picker was a flat, scrollable
// grid of every 30-min slot from 09:00-22:30 (28 tap targets). Replaced
// below with a two-tap hour -> minute picker over the exact same domain
// (SLOT_START/SLOT_END/SLOT_STEP) - "choose a day [strip, unchanged], choose
// a time [hour chips, then minute chips for that hour]" - so there is
// nothing left to scroll through. Conflict/overlap awareness is unchanged:
// hours/minutes that clash still dim + dash (the exact pick also strikes),
// and the summary row still warns - never blocks - on an overlap.
//
// Redesign issue #8: wrapped in a KeyboardAvoidingView so the editable
// message stays visible above the keyboard while typing, mirroring
// ConversationScreen / MessageActionsSheet's EditMessageSheet (Expo SDK 57
// edge-to-edge: adjustResize no longer moves content).

export type Interval = { starts_at: string; ends_at: string }; // ISO

export type BookingSheetProps = {
  visible: boolean;
  customerName: string;
  /** Avatar tint for this conversation. Avatar.tsx derives its tint from
   *  the name (the same avatarTint() the conversation's own avatar uses),
   *  so this is accepted for the drop-in contract but not consumed here. */
  tint?: string;
  services: Service[]; // active services only; has duration_min, buffer_min, price_min/max
  bookings: Interval[]; // existing bookings across ~14 days, for conflict detection
  addrLine: string; // from utils/address.ts addressLine(...)
  accessNotes?: string;
  locale: string; // 'en'|'fr'|'es'|'pt'|'ru' for date formatting
  onClose: () => void;
  onConfirm: (p: { serviceId: string; startsAtISO: string; message: string; send: boolean }) => void;
};

// Inline design values with no theme token (prototype §5 / README colour table).
const SCRIM = 'rgba(5,5,5,0.6)'; // sheet scrim
const SEL_BORDER = 'rgba(168,198,160,0.45)'; // selected chip / day / hour / minute border
const SEND_ON_BORDER = 'rgba(168,198,160,0.34)'; // send-row border when on
const MSG_BORDER = 'rgba(221,165,136,0.3)'; // message card border (clay .3)
const CONFLICT_BORDER = 'rgba(229,143,130,0.3)'; // summary conflict border (.3, not the .32 token)

const SLOT_START = 540; // 09:00 in minutes
const SLOT_END = 1350; // 22:30 in minutes
const SLOT_STEP = 30; // 30-min granularity -> 14 hours (09-22) x 2 minutes-of-hour (00/30)
const PAD_FALLBACK = 15; // prototype's fixed existing-booking pad

// French month / weekday names for the client-facing confirmation, which
// is always French in this demo regardless of UI locale (§5).
const FR_MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const FR_WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

const pad2 = (n: number) => String(n).padStart(2, '0');
const hhmm = (min: number) => `${pad2(Math.floor(min / 60))}:${pad2(min % 60)}`;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const dayKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// Chip meta: "{duration_min} min · {price} €" (prototype rawServices meta,
// e.g. "60 min · 70 €", range "130–160 €"). Price range uses an en dash.
function priceLabel(s: Service): string | null {
  if (s.price_min == null) return null;
  if (s.price_max != null && s.price_max !== s.price_min) return `${s.price_min}–${s.price_max} €`;
  return `${s.price_min} €`;
}
function serviceMeta(s: Service): string {
  const p = priceLabel(s);
  return p ? `${s.duration_min} min · ${p}` : `${s.duration_min} min`;
}

// Localized date label, falling back to 'en' on an unsupported locale (§5).
function fmtDate(d: Date, locale: string, opts: Intl.DateTimeFormatOptions): string {
  try {
    return d.toLocaleDateString(locale, opts);
  } catch {
    return d.toLocaleDateString('en', opts);
  }
}

export function BookingSheet(props: BookingSheetProps) {
  const { visible, customerName, services, bookings, addrLine, accessNotes, locale, onClose, onConfirm } = props;
  const { t } = useTranslation();

  // Own selection state (qbSvc/qbDate/qbTime/qbTimeSet/qbSend/qbMsgEdit).
  const [qbSvc, setQbSvc] = useState(0);
  const [qbDate, setQbDate] = useState(0);
  const [qbTime, setQbTime] = useState('');
  const [qbTimeSet, setQbTimeSet] = useState(false);
  const [qbSend, setQbSend] = useState(true);
  const [qbMsgEdit, setQbMsgEdit] = useState<string | null>(null);

  // Opening (visible false -> true) resets the time selection and any message
  // edit, so the sheet never opens on a stale selection (§5). Uses React's
  // "adjust state on a prop change during render" pattern rather than an
  // effect, avoiding a cascading setState-in-effect.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setQbTimeSet(false);
      setQbMsgEdit(null);
    }
  }

  // Real 14-day strip from today (local midnight) - not the prototype's demo base.
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dates = Array.from({ length: 14 }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
  const dIdx = Math.min(qbDate, 13);
  const selD = dates[dIdx];
  const selKey = dayKey(selD);

  const svcIdx = services.length ? Math.min(qbSvc, services.length - 1) : -1;
  const svc = svcIdx >= 0 ? services[svcIdx] : null;
  const serviceDur = svc?.duration_min ?? 60;
  const serviceBuf = svc?.buffer_min ?? 0;
  // PAD (existing-booking pad): Interval carries no per-booking buffer, so
  // we use the selected service's buffer, falling back to the prototype's
  // constant 15 when the service defines none (§5 conflict rule).
  const PAD = serviceBuf > 0 ? serviceBuf : PAD_FALLBACK;

  // Selected day's bookings as [startMinuteOfDay, durationMin], read as
  // literal wall-clock from the ISO string (matches NewBookingScreen).
  const busy = bookings
    .filter((b) => b.starts_at.slice(0, 10) === selKey)
    .map((b) => {
      const start = toMin(b.starts_at.slice(11, 16));
      const dur = Math.max(0, Math.round((Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 60000));
      return [start, dur] as const;
    });

  const clashAt = (m: number) => busy.some(([start, dur]) => m < start + dur + PAD && start < m + serviceDur + serviceBuf);

  // The bookable domain (09:00-22:30, 30-min steps) - single source of truth
  // for the default slot and for the hour chips / each hour's minute chips.
  const slots: number[] = [];
  for (let m = SLOT_START; m <= SLOT_END; m += SLOT_STEP) slots.push(m);
  const hours = Array.from(new Set(slots.map((m) => Math.floor(m / 60))));
  const hourSlots = (h: number) => slots.filter((m) => Math.floor(m / 60) === h);
  const firstFree = slots.find((m) => !clashAt(m));
  // While qbTimeSet is false the selection is the first free slot; changing
  // the day or service clears qbTimeSet, so it re-defaults.
  const curT = qbTimeSet && qbTime ? qbTime : hhmm(firstFree ?? SLOT_START);
  const selClash = clashAt(toMin(curT));

  // Client-facing confirmation (French, verbatim - §5 / prototype L2942).
  // ’ = ' apostrophe, ✅ = ✅, — = — : design product copy,
  // reproduced exactly. Renders e.g. "C'est confirmé ✅ Massage suédois
  // (60 min · 70 €) aujourd'hui à 09h00. Adresse : … — …. À très bientôt !"
  const svcName = svc?.name ?? '';
  const meta = svc ? serviceMeta(svc) : '';
  const dayFr = dIdx === 0 ? 'aujourd’hui' : dIdx === 1 ? 'demain' : `${FR_WEEKDAYS[selD.getDay()]} ${selD.getDate()} ${FR_MONTHS[selD.getMonth()]}`;
  const accessPart = accessNotes ? ` — ${accessNotes}` : '';
  const generated = `C’est confirmé ✅ ${svcName} (${meta}) ${dayFr} à ${curT.replace(':', 'h')}. Adresse : ${addrLine}${accessPart}. À très bientôt !`;
  const message = qbMsgEdit != null ? qbMsgEdit : generated;

  if (!visible) return null;

  const monthLab = fmtDate(selD, locale, { month: 'long', year: 'numeric' });
  const summaryLab = `${fmtDate(selD, locale, { weekday: 'long', day: 'numeric', month: 'long' })} · ${curT}${selClash ? ` · ${t('qb_conflict')}` : ''}`;
  const startsAtISO = `${selKey}T${curT}:00+00:00`;

  // Hour -> minute pickers, derived from the same `slots`/`hourSlots` above.
  // Picking an hour keeps the current minute when it is valid for that hour
  // (always true here, since every hour in range shares {00,30}); picking a
  // minute keeps the current hour. Either tap pins the choice (qbTimeSet),
  // same as tapping a slot used to.
  const curHH = Number(curT.slice(0, 2));
  const curMM = curT.slice(3, 5);
  const minutesForHour = (h: number) => hourSlots(h).map((m) => pad2(m % 60));
  const hourFullyBusy = (h: number) => hourSlots(h).every(clashAt);
  const minuteOptions = minutesForHour(curHH);

  const pickHour = (h: number) => {
    const mins = minutesForHour(h);
    setQbTime(`${pad2(h)}:${mins.includes(curMM) ? curMM : (mins[0] ?? '00')}`);
    setQbTimeSet(true);
  };
  const pickMinute = (mm: string) => {
    setQbTime(`${pad2(curHH)}:${mm}`);
    setQbTimeSet(true);
  };

  const confirm = () => {
    if (!svc) return;
    onConfirm({ serviceId: svc.service_id, startsAtISO, message, send: qbSend });
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
      <Pressable testID="qb-scrim" accessibilityLabel={t('cancel')} onPress={onClose} style={styles.scrim} />
      <SheetUp testID="booking-sheet" style={styles.sheet}>
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={styles.grabber} />

          {/* Header: client avatar (not editable), title, name, close */}
          <View style={styles.header}>
            <Avatar name={customerName} size={34} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>{t('qb_title')}</Text>
              <Text style={styles.name}>{customerName}</Text>
            </View>
            <Pressable testID="qb-close" accessibilityRole="button" accessibilityLabel={t('cancel')} onPress={onClose} hitSlop={8} style={styles.close}>
              <Text style={styles.closeGlyph}>✕</Text>
            </Pressable>
          </View>

          {/* Service chips (active only) */}
          <Text style={styles.sectionLabel}>{t('nb_service')}</Text>
          <View style={styles.chips}>
            {services.map((s, i) => {
              const on = i === svcIdx;
              return (
                <Pressable
                  key={s.service_id}
                  testID={`qb-svc-${s.service_id}`}
                  accessibilityRole="button"
                  onPress={() => {
                    setQbSvc(i);
                    setQbTimeSet(false); // changing service re-defaults the time
                  }}
                  style={[styles.chip, { backgroundColor: on ? colors.sageDim : colors.s1, borderColor: on ? SEL_BORDER : colors.line }]}
                >
                  <Text style={[styles.chipName, { color: on ? colors.sage : colors.t2 }]}>{s.name ?? ''}</Text>
                  <Text style={[styles.chipMeta, { color: on ? colors.sage : colors.t3 }]}>{serviceMeta(s)}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* Day strip: real 14 days from today */}
          <View style={styles.whenHeader}>
            <Text style={styles.sectionLabel}>{t('qb_when')}</Text>
            <Text style={styles.monthLab}>{monthLab}</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.stripScroll} contentContainerStyle={styles.strip}>
            {dates.map((d, i) => {
              const on = i === dIdx;
              return (
                <Pressable
                  key={i}
                  testID={`qb-date-${i}`}
                  accessibilityRole="button"
                  onPress={() => {
                    setQbDate(i);
                    setQbTimeSet(false); // changing day re-defaults the time
                  }}
                  style={[styles.dateCell, { backgroundColor: on ? colors.sageDim : colors.s1, borderColor: on ? SEL_BORDER : colors.line }]}
                >
                  <Text style={[styles.dateWd, { color: on ? colors.sage : colors.t3 }]}>{fmtDate(d, locale, { weekday: 'short' })}</Text>
                  <Text style={[styles.dateNum, { color: on ? colors.sage : colors.tx }]}>{d.getDate()}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Time: hour first (<=14 taps, no scrolling), then minute for that
              hour - replaces the old flat 28-slot list (#7). An hour dims
              when every minute in it clashes; a minute dims + strikes when
              that exact hour+minute clashes - the same dashed/struck/dimmed
              treatment the flat list used, just spread over two short rows
              instead of one long scrolling one. */}
          <Text style={styles.timeLabel}>{t('nb_time')}</Text>
          <View style={styles.hourWrap}>
            {hours.map((h) => {
              const on = h === curHH;
              const full = !on && hourFullyBusy(h);
              return (
                <Pressable
                  key={h}
                  testID={`qb-hour-${pad2(h)}`}
                  accessibilityRole="button"
                  onPress={() => pickHour(h)}
                  style={[
                    styles.hourChip,
                    {
                      backgroundColor: on ? colors.sageDim : colors.s1,
                      borderColor: full ? colors.line : on ? SEL_BORDER : colors.line,
                      borderStyle: full ? 'dashed' : 'solid',
                      opacity: full ? 0.45 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.hourTxt, { color: on ? colors.sage : full ? colors.t3 : colors.t2 }]}>{pad2(h)}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.minuteRow}>
            {minuteOptions.map((mm) => {
              const on = mm === curMM;
              const cl = clashAt(curHH * 60 + Number(mm));
              return (
                <Pressable
                  key={mm}
                  testID={`qb-min-${mm}`}
                  accessibilityRole="button"
                  onPress={() => pickMinute(mm)}
                  style={[
                    styles.minuteChip,
                    {
                      backgroundColor: on ? colors.sageDim : colors.s1,
                      borderColor: cl && !on ? colors.line : on ? SEL_BORDER : colors.line,
                      borderStyle: cl && !on ? 'dashed' : 'solid',
                      opacity: cl && !on ? 0.45 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.minuteTxt, { color: on ? colors.sage : cl ? colors.t3 : colors.t2, textDecorationLine: cl ? 'line-through' : 'none' }]}>:{mm}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* Selected-datetime summary: danger + conflict label when it clashes (warns, never blocks) */}
          <View testID="qb-summary" style={[styles.summary, { backgroundColor: selClash ? colors.dangerDim : colors.s1, borderColor: selClash ? CONFLICT_BORDER : colors.line }]}>
            <View style={[styles.summaryDot, { backgroundColor: selClash ? colors.danger : colors.t2 }]} />
            <Text testID="qb-summary-text" style={[styles.summaryTxt, { color: selClash ? colors.danger : colors.t2 }]}>
              {summaryLab}
            </Text>
          </View>

          {/* Address (read-only) */}
          <View style={styles.addr}>
            <View style={styles.pin} />
            <Text style={styles.addrTxt}>{addrLine}</Text>
          </View>

          {/* Send toggle - flips the CTA label */}
          <Pressable testID="qb-send-toggle" accessibilityRole="switch" accessibilityState={{ checked: qbSend }} onPress={() => setQbSend((v) => !v)} style={[styles.sendRow, { backgroundColor: qbSend ? colors.sageDim : colors.s1, borderColor: qbSend ? SEND_ON_BORDER : colors.line }]}>
            <AnimatedToggle on={qbSend} width={34} height={20} knobSize={16} padding={2} knobColor={colors.tx} trackOn={colors.sage} trackOff={colors.s3} />
            <Text style={[styles.sendTxt, { color: qbSend ? colors.sage : colors.t2 }]}>{t('qb_send')}</Text>
          </Pressable>

          {/* Editable message - only when sending */}
          {qbSend && (
            <View testID="qb-message" style={styles.msgCard}>
              <View style={styles.msgHeader}>
                <Text style={styles.msgLabel}>{t('qb_preview')}</Text>
                {qbMsgEdit != null && (
                  <Pressable testID="qb-reset" accessibilityRole="button" onPress={() => setQbMsgEdit(null)} hitSlop={8}>
                    <Text style={styles.msgReset}>{t('qb_reset')}</Text>
                  </Pressable>
                )}
              </View>
              <TextInput
                testID="qb-message-input"
                multiline
                value={message}
                onChangeText={(text) => setQbMsgEdit(text)} // editing pins the text (qbMsgEdit); service/date/time stop rewriting it
                textAlignVertical="top"
                style={styles.msgInput}
              />
            </View>
          )}

          {/* CTA + footer note */}
          <Pressable testID="qb-cta" accessibilityRole="button" onPress={confirm} style={styles.cta}>
            <Text style={styles.ctaTxt}>{qbSend ? t('qb_cta') : t('qb_cta_only')}</Text>
          </Pressable>
          <Text style={styles.note}>{t('qb_note')}</Text>
        </ScrollView>
      </SheetUp>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 44, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: SCRIM },
  sheet: {
    backgroundColor: colors.s2,
    borderTopLeftRadius: radius.sheet, // 22
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 1,
    borderTopColor: colors.line2,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  body: { paddingTop: 8, paddingHorizontal: 18, paddingBottom: 20 }, // sheet padding 8 18 20
  grabber: { width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line2, alignSelf: 'center', marginTop: 4, marginBottom: 15 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 17 },
  title: { fontSize: 15.5, fontFamily: fonts.bodyBold, color: colors.tx, letterSpacing: em(15.5, 0.01) },
  name: { fontSize: 12, fontFamily: fonts.body, color: colors.t3, marginTop: 1 },
  close: { width: 30, height: 30, borderRadius: radius.round, backgroundColor: colors.s3, alignItems: 'center', justifyContent: 'center' },
  closeGlyph: { fontSize: 15, color: colors.t2 },
  sectionLabel: { ...label, marginBottom: 8 }, // 11 / 700 / .05em / uppercase / t3
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 17 },
  chip: { paddingVertical: 9, paddingHorizontal: 12, borderRadius: radius.chip, borderWidth: 1 }, // radius 11
  chipName: { fontSize: 13, fontFamily: fonts.bodySemibold },
  chipMeta: { fontSize: 10.5, fontFamily: fonts.mono, marginTop: 2 }, // mono is 500-only in this app
  whenHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  monthLab: { fontSize: 11, fontFamily: fonts.bodyBold, color: colors.t2 },
  stripScroll: { marginBottom: 10 },
  strip: { gap: 6, paddingBottom: 3 },
  dateCell: { width: 46, paddingTop: 7, paddingBottom: 8, borderRadius: radius.chip, borderWidth: 1, alignItems: 'center', gap: 2 },
  dateWd: { fontSize: 9, fontFamily: fonts.bodyBold, letterSpacing: em(9, 0.04), textTransform: 'uppercase' },
  dateNum: { fontSize: 15, fontFamily: fonts.mono, lineHeight: 16.5 }, // 15 * 1.1
  timeLabel: { ...label, marginTop: 2, marginBottom: 8 }, // same 11/700/.05em/uppercase/t3 treatment as sectionLabel
  hourWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  hourChip: { width: 44, paddingVertical: 8, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
  hourTxt: { fontSize: 12.5, fontFamily: fonts.mono },
  minuteRow: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  minuteChip: { width: 58, paddingVertical: 8, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
  minuteTxt: { fontSize: 12.5, fontFamily: fonts.mono },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 13, borderRadius: radius.input, borderWidth: 1, marginBottom: 11 },
  summaryDot: { width: 7, height: 7, borderRadius: radius.round },
  summaryTxt: { flex: 1, fontSize: 12.5, fontFamily: fonts.bodySemibold, lineHeight: 16.875 }, // 12.5 * 1.35
  addr: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 11, paddingHorizontal: 13, borderRadius: radius.input, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.s1, marginBottom: 11 },
  pin: { width: 9, height: 9, backgroundColor: colors.sage, borderTopLeftRadius: 4.5, borderTopRightRadius: 4.5, borderBottomRightRadius: 4.5, borderBottomLeftRadius: 0, transform: [{ rotate: '-45deg' }] },
  addrTxt: { flex: 1, fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.t2, lineHeight: 16.875 },
  sendRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11, paddingHorizontal: 13, borderRadius: radius.input, borderWidth: 1, marginBottom: 14 },
  sendTxt: { flex: 1, fontSize: 13, fontFamily: fonts.bodySemibold, lineHeight: 17.55 }, // 13 * 1.35
  msgCard: { borderRadius: radius.input, backgroundColor: colors.clayDim, borderWidth: 1, borderColor: MSG_BORDER, marginBottom: 14, overflow: 'hidden' },
  msgHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 10, paddingHorizontal: 13 },
  msgLabel: { fontSize: 10, fontFamily: fonts.bodyBold, letterSpacing: em(10, 0.06), textTransform: 'uppercase', color: colors.clay },
  msgReset: { fontSize: 11, fontFamily: fonts.bodyBold, color: colors.clay, opacity: 0.85 },
  msgInput: { paddingTop: 6, paddingHorizontal: 13, paddingBottom: 12, fontSize: 13, lineHeight: 18.85, color: colors.tx, minHeight: 94 }, // lh 1.45; ~4 rows
  cta: { paddingVertical: 14, borderRadius: radius.cardSm, backgroundColor: colors.sage, alignItems: 'center' }, // radius 13
  ctaTxt: { fontSize: 14.5, fontFamily: fonts.bodyBold, color: colors.bg }, // #141310
  note: { fontSize: 11.5, fontFamily: fonts.body, color: colors.t3, textAlign: 'center', marginTop: 10, lineHeight: 16.1 }, // 11.5 * 1.4
});
