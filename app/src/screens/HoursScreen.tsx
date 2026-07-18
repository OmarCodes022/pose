import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Button, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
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

// SPEC.md section 3.2 / 10.5: weekly template + exceptions (closed
// days, or a modified-hours date range).
const WEEKDAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function HoursScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['availability'];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchAvailability(client),
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey });

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (isError || !data) {
    return (
      <View style={styles.center}>
        <Text>Could not load hours.</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.sectionTitle}>Weekly template</Text>
      {WEEKDAY_LABELS.map((label, weekday) => (
        <WeekdaySection
          key={weekday}
          label={label}
          weekday={weekday}
          rules={data.weekly_rules.filter((rule) => rule.weekday === weekday)}
          client={client}
          onChanged={invalidate}
        />
      ))}

      <Text style={styles.sectionTitle}>Exceptions</Text>
      {data.exceptions.map((exception) => (
        <ExceptionRow key={exception.exception_id} exception={exception} client={client} onChanged={invalidate} />
      ))}
      <AddExceptionForm client={client} onChanged={invalidate} />
    </ScrollView>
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
    <View style={styles.section}>
      <Text style={styles.weekdayLabel}>{label}</Text>
      {rules.map((rule) => (
        <View key={rule.rule_id} style={styles.ruleRow}>
          <Text style={styles.ruleText}>
            {rule.start_time.slice(0, 5)} - {rule.end_time.slice(0, 5)}
            {rule.service_id ? ' (one service)' : ''}
          </Text>
          <Button title="Remove" onPress={() => void handleRemove(rule.rule_id)} />
        </View>
      ))}
      <View style={styles.addRow}>
        <TextInput style={styles.timeInput} placeholder="09:00" value={startTime} onChangeText={setStartTime} />
        <TextInput style={styles.timeInput} placeholder="18:00" value={endTime} onChangeText={setEndTime} />
        <Button title="Add" onPress={() => void handleAdd()} disabled={isSubmitting} />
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

  return (
    <View style={styles.ruleRow}>
      <Text style={styles.ruleText}>
        {exception.date_from} to {exception.date_to} - {exception.kind}
      </Text>
      <Button title="Remove" onPress={() => void handleRemove()} />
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
    <View style={styles.section}>
      <TextInput style={styles.input} placeholder="2026-12-25" value={dateFrom} onChangeText={setDateFrom} />
      <TextInput style={styles.input} placeholder="2026-12-25" value={dateTo} onChangeText={setDateTo} />
      <View style={styles.kindRow}>
        <Button title="Closed" onPress={() => setKind('closed')} disabled={kind === 'closed'} />
        <Button title="Modified" onPress={() => setKind('modified')} disabled={kind === 'modified'} />
      </View>
      {hasError && <Text style={styles.error}>Could not add this exception. Try again.</Text>}
      <Button title="Add exception" onPress={() => void handleAdd()} disabled={isSubmitting} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 12,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
  },
  section: {
    gap: 6,
  },
  weekdayLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666666',
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  ruleText: {
    fontSize: 15,
  },
  addRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  timeInput: {
    fontSize: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
    width: 70,
  },
  input: {
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  kindRow: {
    flexDirection: 'row',
    gap: 8,
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
});
