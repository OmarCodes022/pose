import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createException,
  createRule,
  deleteException,
  deleteRule,
  fetchAvailability,
  updateRule,
  type AvailabilityException,
  type WeeklyRule,
} from '../api/availability';
import { useApiClient } from '../api/useApiClient';
import { Entrance, PressableScale } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import '../i18n';
import { colors, em, fonts, label as labelStyle, radius } from '../theme';

// Availability (isHours), in the posé dark visual language: a WEEKLY HOURS
// block (one row per day → time-range pills, or an italic "Closed") and an
// EXCEPTIONS block of closed-date cards plus a dashed "+ Exceptions"
// affordance. The read-only layout matches the reference screenshot; every
// row/card is now also an inline editor (revealed on tap, same pattern as
// AddException) wired to the real availability API. SPEC.md 3.2/10.5.
// Copy comes from the i18n resources (design wd_*/hours_* keys plus app_*
// additions); weekday and month names follow the app language.

const WEEKDAY_KEYS = ['wd_mon', 'wd_tue', 'wd_wed', 'wd_thu', 'wd_fri', 'wd_sat', 'wd_sun'] as const;

// Month names in the app language for the exception cards; timeZone UTC
// so the calendar date never shifts across the formatter's zone.
function useMonthFormatter(): Intl.DateTimeFormat {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  return useMemo(() => new Intl.DateTimeFormat(lang, { month: 'short', timeZone: 'UTC' }), [lang]);
}

// The design shows a friendly date on each exception card ("25 Dec 2026")
// rather than the raw ISO string. Falls back to the raw value if it does
// not parse as YYYY-MM-DD.
function formatDay(iso: string, monthFmt: Intl.DateTimeFormat): string {
  const parts = iso.split('-').map(Number);
  const [y, m, d] = parts;
  if (parts.length !== 3 || !y || !m || !d || m < 1 || m > 12) return iso;
  return `${d} ${monthFmt.format(new Date(Date.UTC(y, m - 1, d)))} ${y}`;
}

function exceptionRange(from: string, to: string, monthFmt: Intl.DateTimeFormat): string {
  return from === to ? formatDay(from, monthFmt) : `${formatDay(from, monthFmt)} – ${formatDay(to, monthFmt)}`;
}

// Secondary line: the inclusive span in days, derived purely from the two
// dates (availability_exceptions has no name field, unlike the design's
// static mock which labels each holiday).
function exceptionSpan(from: string, to: string, t: TFunction): string {
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return '';
  const days = Math.round((b - a) / 86_400_000) + 1;
  return t('app_day_count', { count: days, n: days });
}

// Times move between the API ("09:00:00") and the editor ("09:00"). toHHMM
// trims for display; toApiTime validates a user-typed value and pads it back
// to the API's HH:MM:SS shape, returning null when it is not a real time.
function toHHMM(time: string): string {
  return time.slice(0, 5);
}

function toApiTime(value: string): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${match[2]}:00`;
}

export function HoursScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['availability'];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchAvailability(client),
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey });
  const weekdayLabels = WEEKDAY_KEYS.map((key) => t(key));

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <Entrance>
        <ScreenHeader title={t('set_hours')} />
      </Entrance>
      {isLoading ? (
        <Entrance style={{ paddingVertical: 48, alignItems: 'center' }}>
          <ActivityIndicator color={colors.sage} />
        </Entrance>
      ) : isError || !data ? (
        <Entrance style={{ paddingVertical: 40, alignItems: 'center' }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>{t('app_err_load_hours')}</Text>
        </Entrance>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} showsVerticalScrollIndicator={false}>
          <Entrance>
            <SectionLabel text={t('hours_weekly')} style={{ paddingTop: 16 }} />
          </Entrance>
          <Entrance delay={30}>
            <EditAllHours rules={data.weekly_rules} client={client} onChanged={invalidate} />
          </Entrance>
          <View style={{ paddingHorizontal: 18 }}>
            {weekdayLabels.map((label, weekday) => (
              <Entrance key={weekday} delay={40 + weekday * 35}>
                <WeekdayRow
                  label={label}
                  weekday={weekday}
                  rules={data.weekly_rules.filter((rule) => rule.weekday === weekday)}
                  client={client}
                  onChanged={invalidate}
                />
              </Entrance>
            ))}
          </View>

          <Entrance delay={40 + weekdayLabels.length * 35}>
            <SectionLabel text={t('hours_exceptions')} style={{ paddingTop: 20 }} />
          </Entrance>
          <View style={{ paddingHorizontal: 18, gap: 9 }}>
            {data.exceptions.map((exception, index) => (
              <Entrance key={exception.exception_id} delay={40 + (weekdayLabels.length + index) * 35}>
                <ExceptionRow exception={exception} client={client} onChanged={invalidate} />
              </Entrance>
            ))}
            <Entrance delay={40 + (weekdayLabels.length + data.exceptions.length) * 35}>
              <AddException client={client} onChanged={invalidate} />
            </Entrance>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

type Draft = { rule_id?: string; start: string; end: string };
type NormalisedInterval = { rule_id?: string; start_time: string; end_time: string };

// Validates + normalises the editor's HH:MM drafts into the API's HH:MM:SS
// shape (shared by the per-day editor and the Edit-all editor). Returns the
// first validation error rather than throwing, so callers can surface it.
function normaliseDrafts(drafts: Draft[], t: TFunction): { ok: true; values: NormalisedInterval[] } | { ok: false; error: string } {
  const values: NormalisedInterval[] = [];
  for (const draft of drafts) {
    const start = toApiTime(draft.start);
    const end = toApiTime(draft.end);
    if (!start || !end) return { ok: false, error: t('app_err_time_format') };
    if (start >= end) return { ok: false, error: t('app_err_interval_order') };
    values.push({ rule_id: draft.rule_id, start_time: start, end_time: end });
  }
  return { ok: true, values };
}

// The shared interval editor body: one HH:MM pair per interval (add / remove),
// an "+ Add interval" affordance, an inline error, and Cancel / Save buttons.
// Clearing every interval flips the Save button to a "set closed" affordance.
// Used by both the per-day WeekdayRow and the all-days EditAllHours.
function IntervalEditor({
  title,
  labelPrefix,
  note,
  drafts,
  setDrafts,
  error,
  isSaving,
  saveLabel,
  closedLabel,
  onCancel,
  onSave,
}: {
  title: string;
  labelPrefix: string;
  note?: string;
  drafts: Draft[];
  setDrafts: Dispatch<SetStateAction<Draft[]>>;
  error: string | null;
  isSaving: boolean;
  saveLabel: string;
  closedLabel: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  const { t } = useTranslation();
  function setDraft(index: number, patch: Partial<Draft>) {
    setDrafts((current) => current.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)));
  }

  return (
    <View style={{ gap: 9 }}>
      <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{title}</Text>
      {note && <Text style={{ fontSize: 12.5, fontFamily: fonts.body, color: colors.amber }}>{note}</Text>}

      {drafts.length === 0 ? (
        <Text style={{ fontSize: 13, fontFamily: fonts.serifItalic, color: colors.t3 }}>{t('closed_day')}</Text>
      ) : (
        drafts.map((draft, index) => (
          <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              style={{ ...fieldStyle, flex: 1 }}
              placeholder="09:00"
              placeholderTextColor={colors.t3}
              value={draft.start}
              onChangeText={(text) => setDraft(index, { start: text })}
              autoCapitalize="none"
              keyboardType="numbers-and-punctuation"
              accessibilityLabel={t('app_interval_start', { label: labelPrefix, n: index + 1 })}
            />
            <Text style={{ fontSize: 14, fontFamily: fonts.body, color: colors.t3 }}>–</Text>
            <TextInput
              style={{ ...fieldStyle, flex: 1 }}
              placeholder="17:00"
              placeholderTextColor={colors.t3}
              value={draft.end}
              onChangeText={(text) => setDraft(index, { end: text })}
              autoCapitalize="none"
              keyboardType="numbers-and-punctuation"
              accessibilityLabel={t('app_interval_end', { label: labelPrefix, n: index + 1 })}
            />
            <PressableScale
              onPress={() => setDrafts((current) => current.filter((_, i) => i !== index))}
              accessibilityLabel={t('app_interval_remove', { label: labelPrefix, n: index + 1 })}
              style={{ width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ fontSize: 16, color: colors.t2, fontFamily: fonts.body }}>×</Text>
            </PressableScale>
          </View>
        ))
      )}

      <PressableScale
        onPress={() => setDrafts((current) => [...current, { start: '', end: '' }])}
        style={{ paddingVertical: 9, borderRadius: 11, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line2, alignItems: 'center' }}
      >
        <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.t2 }}>+ {t('app_add_interval')}</Text>
      </PressableScale>

      {error && <Text style={{ fontSize: 13, color: colors.danger, fontFamily: fonts.body }}>{error}</Text>}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <PressableScale onPress={onCancel} style={{ flex: 1, paddingVertical: 12, borderRadius: 11, borderWidth: 1, borderColor: colors.line2, alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.t2 }}>{t('cancel')}</Text>
        </PressableScale>
        <PressableScale onPress={onSave} disabled={isSaving} style={{ flex: 1, paddingVertical: 12, borderRadius: 11, backgroundColor: colors.sage, alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontFamily: fonts.bodyBold, color: colors.bg }}>{drafts.length === 0 ? closedLabel : saveLabel}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

// One weekday: collapsed it is the read-only reference row (88px label +
// interval pills, or an italic "Closed"). Tapping it reveals an inline
// editor where each interval is a pair of HH:MM inputs (add / remove more
// than one), Save diffs the drafts against the existing rules
// (create/update/delete), and clearing every interval sets the day Closed.
function WeekdayRow({
  label,
  weekday,
  rules,
  client,
  onChanged,
}: {
  label: string;
  weekday: number;
  rules: WeeklyRule[];
  client: ReturnType<typeof useApiClient>;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setDrafts(rules.map((rule) => ({ rule_id: rule.rule_id, start: toHHMM(rule.start_time), end: toHHMM(rule.end_time) })));
    setError(null);
    setIsOpen(true);
  }

  async function handleSave() {
    // Normalise + validate every interval before touching the API.
    const result = normaliseDrafts(drafts, t);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const normalised = result.values;

    setIsSaving(true);
    setError(null);
    try {
      const keptIds = new Set(normalised.map((n) => n.rule_id).filter(Boolean));
      for (const rule of rules) {
        if (!keptIds.has(rule.rule_id)) await deleteRule(client, rule.rule_id);
      }
      for (const item of normalised) {
        if (item.rule_id) {
          await updateRule(client, item.rule_id, { start_time: item.start_time, end_time: item.end_time });
        } else {
          await createRule(client, { weekday, start_time: item.start_time, end_time: item.end_time });
        }
      }
      setIsOpen(false);
      onChanged();
    } catch {
      setError(t('app_err_save_hours'));
    } finally {
      setIsSaving(false);
    }
  }

  if (!isOpen) {
    return (
      <PressableScale
        onPress={open}
        style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line }}
      >
        <Text style={{ width: 88, fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.t2, paddingTop: 4 }}>{label}</Text>
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          {rules.length === 0 ? (
            <Text style={{ fontSize: 13, fontFamily: fonts.serifItalic, color: colors.t3, paddingVertical: 4 }}>{t('closed_day')}</Text>
          ) : (
            rules.map((rule) => (
              <View
                key={rule.rule_id}
                style={{ backgroundColor: colors.s2, borderWidth: 1, borderColor: colors.line2, borderRadius: 9, paddingVertical: 6, paddingHorizontal: 11 }}
              >
                <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.tx }}>
                  {toHHMM(rule.start_time)} – {toHHMM(rule.end_time)}
                </Text>
              </View>
            ))
          )}
        </View>
        <Text style={{ fontSize: 12, fontFamily: fonts.bodySemibold, color: colors.t3, paddingTop: 5 }}>{t('app_edit')}</Text>
      </PressableScale>
    );
  }

  return (
    <View style={{ paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colors.line }}>
      <IntervalEditor
        title={label}
        labelPrefix={label}
        drafts={drafts}
        setDrafts={setDrafts}
        error={error}
        isSaving={isSaving}
        saveLabel={t('save')}
        closedLabel={t('app_set_closed')}
        onCancel={() => setIsOpen(false)}
        onSave={() => void handleSave()}
      />
    </View>
  );
}

// "Edit all" affordance beside the WEEKLY HOURS header: opens the same
// interval editor but, on save, replaces EVERY weekday's rules with the one
// chosen set of intervals (clear + create across all 7 days). An empty set
// closes every day. Deliberately loud that it overwrites all days.
function EditAllHours({
  rules,
  client,
  onChanged,
}: {
  rules: WeeklyRule[];
  client: ReturnType<typeof useApiClient>;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    // Seed from a sensible default (9-17) rather than any single day, since
    // this applies to all of them; no rule_id so every interval is created.
    setDrafts([{ start: '09:00', end: '17:00' }]);
    setError(null);
    setIsOpen(true);
  }

  async function handleSaveAll() {
    const result = normaliseDrafts(drafts, t);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const normalised = result.values;

    setIsSaving(true);
    setError(null);
    try {
      // Clear every existing rule across all days, then recreate the chosen
      // intervals for each of the 7 weekdays (0-6). An empty set leaves all
      // days closed.
      for (const rule of rules) await deleteRule(client, rule.rule_id);
      for (let weekday = 0; weekday < 7; weekday++) {
        for (const item of normalised) {
          await createRule(client, { weekday, start_time: item.start_time, end_time: item.end_time });
        }
      }
      setIsOpen(false);
      onChanged();
    } catch {
      setError(t('app_err_save_hours'));
    } finally {
      setIsSaving(false);
    }
  }

  if (!isOpen) {
    return (
      <PressableScale onPress={open} accessibilityLabel={t('app_edit_all_days')} style={{ alignSelf: 'flex-end', marginTop: -28, marginBottom: 6, paddingVertical: 4, paddingHorizontal: 18 }}>
        <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.6, textTransform: 'uppercase', color: colors.sage }}>{t('app_edit_all')}</Text>
      </PressableScale>
    );
  }

  return (
    <View style={{ marginHorizontal: 18, marginBottom: 6, padding: 13, borderRadius: 13, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.s1 }}>
      <IntervalEditor
        title={t('app_edit_all_days')}
        labelPrefix={t('app_all_days')}
        note={t('app_edit_all_note')}
        drafts={drafts}
        setDrafts={setDrafts}
        error={error}
        isSaving={isSaving}
        saveLabel={t('app_save_all_days')}
        closedLabel={t('app_set_all_closed')}
        onCancel={() => setIsOpen(false)}
        onSave={() => void handleSaveAll()}
      />
    </View>
  );
}

// A closed-date card: date range as the title (the API has no holiday
// name), inclusive span beneath, a CLOSED / Modified badge, and a delete
// control that removes the underlying availability_exception.
function ExceptionRow({
  exception,
  client,
  onChanged,
}: {
  exception: AvailabilityException;
  client: ReturnType<typeof useApiClient>;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const monthFmt = useMonthFormatter();
  const closed = exception.kind === 'closed';
  const [isDeleting, setIsDeleting] = useState(false);

  async function handleDelete() {
    setIsDeleting(true);
    try {
      await deleteException(client, exception.exception_id);
      onChanged();
    } catch {
      setIsDeleting(false);
    }
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13, paddingHorizontal: 15, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx }}>
          {exceptionRange(exception.date_from, exception.date_to, monthFmt)}
        </Text>
        <Text style={{ fontSize: 12.5, fontFamily: fonts.body, color: colors.t3, marginTop: 1 }}>
          {exceptionSpan(exception.date_from, exception.date_to, t)}
        </Text>
      </View>
      <Text
        style={{
          fontSize: 10.5,
          fontFamily: fonts.bodyBold,
          letterSpacing: 0.42,
          textTransform: 'uppercase',
          color: closed ? colors.danger : colors.amber,
          backgroundColor: closed ? 'rgba(229,143,130,0.13)' : colors.amberDim,
          paddingVertical: 4,
          paddingHorizontal: 9,
          borderRadius: 8,
          overflow: 'hidden',
        }}
      >
        {closed ? t('closed_day') : t('app_modified')}
      </Text>
      <PressableScale
        onPress={() => void handleDelete()}
        disabled={isDeleting}
        accessibilityLabel={t('app_exception_delete', { range: exceptionRange(exception.date_from, exception.date_to, monthFmt) })}
        style={{ width: 32, height: 32, borderRadius: 9, borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontSize: 16, color: colors.t2, fontFamily: fonts.body }}>×</Text>
      </PressableScale>
    </View>
  );
}

// The dashed "+ Exceptions" affordance. Tapping it reveals a compact inline
// form (default state stays collapsed → matches the reference); submitting
// creates a real availability_exception.
function AddException({ client, onChanged }: { client: ReturnType<typeof useApiClient>; onChanged: () => void }) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [kind, setKind] = useState<'closed' | 'modified'>('closed');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);

  async function handleAdd() {
    if (!dateFrom || !dateTo) return;
    setIsSubmitting(true);
    setHasError(false);
    try {
      await createException(client, { date_from: dateFrom, date_to: dateTo, kind });
      setDateFrom('');
      setDateTo('');
      setKind('closed');
      setIsOpen(false);
      onChanged();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!isOpen) {
    return (
      <PressableScale
        onPress={() => setIsOpen(true)}
        style={{ paddingVertical: 12, borderRadius: 13, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line2, alignItems: 'center', marginTop: 2 }}
      >
        <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.t2 }}>+ {t('hours_exceptions')}</Text>
      </PressableScale>
    );
  }

  return (
    <View style={{ gap: 8, marginTop: 2, padding: 13, borderRadius: 13, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.s1 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput style={{ ...fieldStyle, flex: 1 }} placeholder="2026-12-25" placeholderTextColor={colors.t3} value={dateFrom} onChangeText={setDateFrom} autoCapitalize="none" />
        <TextInput style={{ ...fieldStyle, flex: 1 }} placeholder="2026-12-25" placeholderTextColor={colors.t3} value={dateTo} onChangeText={setDateTo} autoCapitalize="none" />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <KindChip label={t('closed_day')} active={kind === 'closed'} onPress={() => setKind('closed')} />
        <KindChip label={t('app_modified')} active={kind === 'modified'} onPress={() => setKind('modified')} />
      </View>
      {hasError && <Text style={{ fontSize: 13.5, color: colors.danger, fontFamily: fonts.body }}>{t('app_err_add_exception')}</Text>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <PressableScale onPress={() => setIsOpen(false)} style={{ flex: 1, paddingVertical: 12, borderRadius: 11, borderWidth: 1, borderColor: colors.line2, alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.t2 }}>{t('cancel')}</Text>
        </PressableScale>
        <PressableScale onPress={() => void handleAdd()} disabled={isSubmitting} style={{ flex: 1, paddingVertical: 12, borderRadius: 11, backgroundColor: colors.sage, alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontFamily: fonts.bodyBold, color: colors.bg }}>{t('app_add_exception')}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

function KindChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: radius.lg, backgroundColor: active ? colors.tx : colors.field, borderWidth: 1, borderColor: active ? colors.tx : colors.line2 }}>
      <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: active ? colors.bg : colors.t2 }}>{label}</Text>
    </PressableScale>
  );
}

function SectionLabel({ text, style }: { text: string; style?: object }) {
  return (
    <Text style={[labelStyle, { paddingHorizontal: 18, paddingBottom: 6, letterSpacing: em(11, 0.13) }, style]}>
      {text}
    </Text>
  );
}

const fieldStyle = {
  backgroundColor: colors.field,
  borderWidth: 1,
  borderColor: colors.line2,
  borderRadius: radius.lg,
  paddingVertical: 11,
  paddingHorizontal: 13,
  fontSize: 14.5,
  fontFamily: fonts.body,
  color: colors.tx,
} as const;
