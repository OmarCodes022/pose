import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createException,
  createRule,
  deleteException,
  deleteRule,
  fetchAvailability,
  type AvailabilityException,
  type WeeklyRule,
} from '../api/availability';
import { useApiClient } from '../api/useApiClient';
import { Entrance, PressableScale } from '../components/anim';
import type { SettingsStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';
import { Header } from './ServicesScreen';

// Business hours, ported from the posé prototype (isHours screen): a
// weekly-hours block with a labelled row per day showing time chips (or an
// italic "Closed"), then an exceptions block of closed-date cards. SPEC.md
// 3.2/10.5. The prototype is read-only; we keep the real add/remove
// controls (styled to the theme) so the screen stays editable.
const L = {
  set_hours: 'Availability',
  hours_weekly: 'Weekly hours',
  hours_exceptions: 'Exceptions',
  closed_day: 'Closed',
} as const;

const WEEKDAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The design shows a friendly date on each exception card ("25 Dec 2026")
// rather than the raw ISO string. Falls back to the raw value if it does
// not parse as YYYY-MM-DD.
function formatDay(iso: string): string {
  const parts = iso.split('-').map(Number);
  const [y, m, d] = parts;
  if (parts.length !== 3 || !y || !m || !d || m < 1 || m > 12) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function exceptionRange(from: string, to: string): string {
  return from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`;
}

// Secondary line: the inclusive span in days, derived purely from the two
// dates (the API has no name field for an exception, unlike the design's
// static mock which shows a holiday name).
function exceptionSpan(from: string, to: string): string {
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return '';
  const days = Math.round((b - a) / 86_400_000) + 1;
  return days <= 1 ? '1 day' : `${days} days`;
}

type Nav = NativeStackNavigationProp<SettingsStackParamList, 'Hours'>;

export function HoursScreen() {
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['availability'];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchAvailability(client),
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey });

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <Entrance>
        <Header title={L.set_hours} onBack={() => navigation.goBack()} insetTop={insets.top} />
      </Entrance>
      {isLoading ? (
        <Entrance style={{ paddingVertical: 48, alignItems: 'center' }}>
          <ActivityIndicator color={colors.sage} />
        </Entrance>
      ) : isError || !data ? (
        <Entrance style={{ paddingVertical: 40, alignItems: 'center' }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load hours.</Text>
        </Entrance>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} showsVerticalScrollIndicator={false}>
          <Entrance>
            <SectionLabel text={L.hours_weekly} style={{ paddingTop: 16 }} />
          </Entrance>
          <View style={{ paddingHorizontal: 18 }}>
            {WEEKDAY_LABELS.map((label, weekday) => (
              <Entrance key={weekday} delay={40 + weekday * 35}>
                <WeekdaySection
                  label={label}
                  weekday={weekday}
                  rules={data.weekly_rules.filter((rule) => rule.weekday === weekday)}
                  client={client}
                  onChanged={invalidate}
                />
              </Entrance>
            ))}
          </View>

          <Entrance delay={40 + WEEKDAY_LABELS.length * 35}>
            <SectionLabel text={L.hours_exceptions} style={{ paddingTop: 20 }} />
          </Entrance>
          <View style={{ paddingHorizontal: 18, gap: 9 }}>
            {data.exceptions.map((exception, index) => (
              <Entrance key={exception.exception_id} delay={40 + (WEEKDAY_LABELS.length + index) * 35}>
                <ExceptionRow exception={exception} client={client} onChanged={invalidate} />
              </Entrance>
            ))}
            <Entrance delay={40 + (WEEKDAY_LABELS.length + data.exceptions.length) * 35}>
              <AddExceptionForm client={client} onChanged={invalidate} />
            </Entrance>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function WeekdaySection({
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
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleAdd() {
    if (!startTime || !endTime) return;
    setIsSubmitting(true);
    try {
      await createRule(client, { weekday, start_time: startTime, end_time: endTime });
      setStartTime('');
      setEndTime('');
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRemove(ruleId: string) {
    await deleteRule(client, ruleId);
    onChanged();
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line }}>
      <Text style={{ width: 88, fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.t2, paddingTop: 4 }}>{label}</Text>
      <View style={{ flex: 1, gap: 8 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          {rules.length === 0 ? (
            <Text style={{ fontSize: 13, fontFamily: fonts.serifItalic, color: colors.t3, paddingVertical: 4 }}>{L.closed_day}</Text>
          ) : (
            rules.map((rule) => (
              <View
                key={rule.rule_id}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.s2, borderWidth: 1, borderColor: colors.line2, borderRadius: 9, paddingVertical: 6, paddingHorizontal: 11 }}
              >
                <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.tx }}>
                  {rule.start_time.slice(0, 5)} – {rule.end_time.slice(0, 5)}
                </Text>
                <PressableScale onPress={() => void handleRemove(rule.rule_id)} hitSlop={6}>
                  <Text style={{ fontSize: 12, fontFamily: fonts.bodySemibold, color: colors.t3 }}>Remove</Text>
                </PressableScale>
              </View>
            ))
          )}
        </View>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <TextInput style={timeInputStyle} placeholder="09:00" placeholderTextColor={colors.t3} value={startTime} onChangeText={setStartTime} />
          <TextInput style={timeInputStyle} placeholder="18:00" placeholderTextColor={colors.t3} value={endTime} onChangeText={setEndTime} />
          <PressableScale onPress={() => void handleAdd()} disabled={isSubmitting} hitSlop={6} style={{ paddingVertical: 6, paddingHorizontal: 10, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.line2 }}>
            <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.sage }}>Add</Text>
          </PressableScale>
        </View>
      </View>
    </View>
  );
}

function ExceptionRow({
  exception,
  client,
  onChanged,
}: {
  exception: AvailabilityException;
  client: ReturnType<typeof useApiClient>;
  onChanged: () => void;
}) {
  async function handleRemove() {
    await deleteException(client, exception.exception_id);
    onChanged();
  }

  const closed = exception.kind === 'closed';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 13, paddingHorizontal: 15, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx }}>
          {exceptionRange(exception.date_from, exception.date_to)}
        </Text>
        <Text style={{ fontSize: 12.5, fontFamily: fonts.body, color: colors.t3, marginTop: 1 }}>
          {exceptionSpan(exception.date_from, exception.date_to)}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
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
          {closed ? L.closed_day : 'Modified'}
        </Text>
        <PressableScale onPress={() => void handleRemove()} hitSlop={6}>
          <Text style={{ fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.t3 }}>Remove</Text>
        </PressableScale>
      </View>
    </View>
  );
}

function AddExceptionForm({ client, onChanged }: { client: ReturnType<typeof useApiClient>; onChanged: () => void }) {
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
      onChanged();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ gap: 8, marginTop: 2 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput style={{ ...fieldStyle, flex: 1 }} placeholder="2026-12-25" placeholderTextColor={colors.t3} value={dateFrom} onChangeText={setDateFrom} />
        <TextInput style={{ ...fieldStyle, flex: 1 }} placeholder="2026-12-25" placeholderTextColor={colors.t3} value={dateTo} onChangeText={setDateTo} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <KindChip label="Closed" active={kind === 'closed'} onPress={() => setKind('closed')} />
        <KindChip label="Modified" active={kind === 'modified'} onPress={() => setKind('modified')} />
      </View>
      {hasError && <Text style={{ fontSize: 13.5, color: colors.danger, fontFamily: fonts.body }}>Could not add this exception. Try again.</Text>}
      <PressableScale
        onPress={() => void handleAdd()}
        disabled={isSubmitting}
        style={{ paddingVertical: 12, borderRadius: 13, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line2, alignItems: 'center' }}
      >
        <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.t2 }}>+ Add exception</Text>
      </PressableScale>
    </View>
  );
}

function KindChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: radius.lg, backgroundColor: active ? colors.tx : colors.s1, borderWidth: 1, borderColor: active ? colors.tx : colors.line2 }}>
      <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: active ? colors.bg : colors.t2 }}>{label}</Text>
    </PressableScale>
  );
}

function SectionLabel({ text, style }: { text: string; style?: object }) {
  return (
    <Text style={{ paddingHorizontal: 18, paddingBottom: 6, fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 1.43, textTransform: 'uppercase', color: colors.t3, ...style }}>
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

const timeInputStyle = {
  width: 66,
  backgroundColor: colors.field,
  borderWidth: 1,
  borderColor: colors.line2,
  borderRadius: radius.sm,
  paddingVertical: 6,
  paddingHorizontal: 8,
  fontSize: 13,
  fontFamily: fonts.body,
  color: colors.tx,
} as const;
