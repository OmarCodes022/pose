import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Button, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { createService, fetchServices, updateService, type Service, type ServiceLabel } from '../api/services';
import { useApiClient } from '../api/useApiClient';
import type { SettingsStackParamList } from '../navigation/types';

// SPEC.md section 10.5: services CRUD with per-language labels,
// prices, durations, buffers, AI notes. Same screen handles create
// (no serviceId in route params) and edit.
interface LabelRow {
  key: number;
  lang: string;
  name: string;
  desc: string;
}

let nextRowKey = 0;

function labelRowsFromService(service: Service | undefined): LabelRow[] {
  if (!service || Object.keys(service.labels).length === 0) {
    return [{ key: nextRowKey++, lang: '', name: '', desc: '' }];
  }
  return Object.entries(service.labels).map(([lang, label]) => ({
    key: nextRowKey++,
    lang,
    name: label.name ?? '',
    desc: label.desc ?? '',
  }));
}

function labelsFromRows(rows: LabelRow[]): Record<string, ServiceLabel> {
  const labels: Record<string, ServiceLabel> = {};
  for (const row of rows) {
    const lang = row.lang.trim();
    if (!lang) continue;
    labels[lang] = { name: row.name.trim(), desc: row.desc.trim() };
  }
  return labels;
}

export function ServiceEditScreen() {
  const route = useRoute<RouteProp<SettingsStackParamList, 'ServiceEdit'>>();
  const navigation = useNavigation<NativeStackNavigationProp<SettingsStackParamList, 'ServiceEdit'>>();
  const serviceId = route.params?.serviceId;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const { data: services, isLoading } = useQuery({
    queryKey: ['services', 'all'],
    queryFn: () => fetchServices(client, true),
  });

  const existing = serviceId ? services?.find((service) => service.service_id === serviceId) : undefined;

  if (serviceId && isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (serviceId && !isLoading && !existing) {
    return (
      <View style={styles.center}>
        <Text>Could not find this service.</Text>
      </View>
    );
  }

  return (
    <ServiceForm
      existing={existing}
      client={client}
      onSaved={() => {
        void queryClient.invalidateQueries({ queryKey: ['services'] });
        navigation.goBack();
      }}
    />
  );
}

function ServiceForm({
  existing,
  client,
  onSaved,
}: {
  existing: Service | undefined;
  client: ReturnType<typeof useApiClient>;
  onSaved: () => void;
}) {
  const [rows, setRows] = useState<LabelRow[]>(() => labelRowsFromService(existing));
  const [durationMin, setDurationMin] = useState(existing ? String(existing.duration_min) : '');
  const [bufferMin, setBufferMin] = useState(existing ? String(existing.buffer_min) : '0');
  const [priceMin, setPriceMin] = useState(existing?.price_min !== null && existing?.price_min !== undefined ? String(existing.price_min) : '');
  const [priceMax, setPriceMax] = useState(existing?.price_max !== null && existing?.price_max !== undefined ? String(existing.price_max) : '');
  const [aiNotes, setAiNotes] = useState(existing?.ai_notes ?? '');
  const [active, setActive] = useState(existing?.active ?? true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);

  function updateRow(key: number, field: keyof Omit<LabelRow, 'key'>, value: string) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  }

  function addRow() {
    setRows((current) => [...current, { key: nextRowKey++, lang: '', name: '', desc: '' }]);
  }

  function removeRow(key: number) {
    setRows((current) => current.filter((row) => row.key !== key));
  }

  async function handleSave() {
    setIsSubmitting(true);
    setHasError(false);
    try {
      const labels = labelsFromRows(rows);
      const fields = {
        labels,
        duration_min: Number(durationMin),
        buffer_min: bufferMin ? Number(bufferMin) : 0,
        price_min: priceMin ? Number(priceMin) : undefined,
        price_max: priceMax ? Number(priceMax) : undefined,
        ai_notes: aiNotes.trim() || undefined,
      };
      if (existing) {
        await updateService(client, existing.service_id, { ...fields, active });
      } else {
        await createService(client, fields);
      }
      onSaved();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  const canSave = durationMin.trim().length > 0 && rows.some((row) => row.lang.trim() && row.name.trim()) && !isSubmitting;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.sectionTitle}>Labels</Text>
      {rows.map((row) => (
        <View key={row.key} style={styles.labelRow}>
          <TextInput
            style={styles.langInput}
            placeholder="fr"
            value={row.lang}
            onChangeText={(value) => updateRow(row.key, 'lang', value)}
          />
          <TextInput
            style={styles.input}
            placeholder="Name"
            value={row.name}
            onChangeText={(value) => updateRow(row.key, 'name', value)}
          />
          <TextInput
            style={styles.input}
            placeholder="Description"
            value={row.desc}
            onChangeText={(value) => updateRow(row.key, 'desc', value)}
          />
          <Button title="Remove" onPress={() => removeRow(row.key)} disabled={rows.length === 1} />
        </View>
      ))}
      <Button title="Add language" onPress={addRow} />

      <Text style={styles.label}>Duration (minutes)</Text>
      <TextInput
        style={styles.input}
        placeholder="60"
        value={durationMin}
        onChangeText={setDurationMin}
        keyboardType="number-pad"
      />

      <Text style={styles.label}>Buffer (minutes)</Text>
      <TextInput
        style={styles.input}
        placeholder="0"
        value={bufferMin}
        onChangeText={setBufferMin}
        keyboardType="number-pad"
      />

      <Text style={styles.label}>Price min</Text>
      <TextInput style={styles.input} placeholder="40" value={priceMin} onChangeText={setPriceMin} keyboardType="decimal-pad" />

      <Text style={styles.label}>Price max</Text>
      <TextInput style={styles.input} placeholder="80" value={priceMax} onChangeText={setPriceMax} keyboardType="decimal-pad" />

      <Text style={styles.label}>AI notes</Text>
      <TextInput style={styles.textArea} multiline value={aiNotes} onChangeText={setAiNotes} />

      {existing && (
        <View style={styles.switchRow}>
          <Text style={styles.label}>Active</Text>
          <Switch value={active} onValueChange={setActive} />
        </View>
      )}

      {hasError && <Text style={styles.error}>Could not save this service. Try again.</Text>}
      <Button title="Save" onPress={() => void handleSave()} disabled={!canSave} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 10,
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
  },
  labelRow: {
    gap: 6,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  langInput: {
    fontSize: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
    width: 80,
  },
  label: {
    fontSize: 13,
    color: '#666666',
    marginTop: 8,
  },
  input: {
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  textArea: {
    minHeight: 60,
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
});
