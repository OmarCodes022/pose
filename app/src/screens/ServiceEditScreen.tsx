import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createService, fetchServices, updateService, type Service, type ServiceLabel } from '../api/services';
import { useApiClient } from '../api/useApiClient';
import { AnimatedToggle, Entrance, PressableScale } from '../components/anim';
import type { SettingsStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';
import { Header } from './ServicesScreen';

// Service create/edit form, ported from the posé prototype (isServiceEdit
// screen): field-boxed name/description, a duration/buffer/price row, an
// AI-instructions box, an Active toggle, and a Save button. SPEC.md 10.5
// keeps per-language labels, so the single design label block becomes one
// row per language. No serviceId in route params = create; one = edit.
const L = {
  svc_new: 'New service',
  svc_edit: 'Edit service',
  svc_labels: 'Name & description',
  svc_duration: 'Duration (min)',
  svc_buffer: 'Buffer (min)',
  svc_price: 'Price (€)',
  svc_ainotes: 'Instructions for the AI',
  svc_active_toggle: 'Active — offered to clients',
  save: 'Save',
} as const;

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
  const insets = useSafeAreaInsets();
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
      <View style={{ flex: 1, backgroundColor: colors.s0, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.sage} />
      </View>
    );
  }

  if (serviceId && !isLoading && !existing) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.s0 }}>
        <Header title={L.svc_edit} onBack={() => navigation.goBack()} insetTop={insets.top} />
        <View style={{ paddingVertical: 40, alignItems: 'center' }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not find this service.</Text>
        </View>
      </View>
    );
  }

  return (
    <ServiceForm
      existing={existing}
      client={client}
      insets={insets}
      onBack={() => navigation.goBack()}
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
  insets,
  onBack,
  onSaved,
}: {
  existing: Service | undefined;
  client: ReturnType<typeof useApiClient>;
  insets: { top: number; bottom: number };
  onBack: () => void;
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
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <Entrance>
        <Header
          title={existing ? L.svc_edit : L.svc_new}
          onBack={onBack}
          insetTop={insets.top}
          right={
            <PressableScale testID="save-service-header" onPress={() => void handleSave()} disabled={!canSave} baseOpacity={canSave ? 1 : 0.999} style={{ paddingVertical: 6, paddingHorizontal: 8 }}>
              <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: canSave ? colors.sage : colors.t3 }}>{L.save}</Text>
            </PressableScale>
          }
        />
      </Entrance>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 24 + insets.bottom }} showsVerticalScrollIndicator={false}>
        <Entrance style={{ gap: 16 }} delay={60}>
        {/* Name & description — one row per language (SPEC.md 10.5) */}
        <View style={{ gap: 8 }}>
          <SectionLabel text={L.svc_labels} />
          {rows.map((row) => (
            <View key={row.key} style={{ gap: 7 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TextInput
                  style={{ ...fieldStyle, width: 66, textAlign: 'center' }}
                  placeholder="fr"
                  placeholderTextColor={colors.t3}
                  autoCapitalize="none"
                  value={row.lang}
                  onChangeText={(value) => updateRow(row.key, 'lang', value)}
                />
                <Pressable onPress={() => removeRow(row.key)} disabled={rows.length === 1} style={{ marginLeft: 'auto', paddingVertical: 6, paddingHorizontal: 8 }}>
                  <Text style={{ fontSize: 12.5, fontFamily: fonts.bodySemibold, color: rows.length === 1 ? colors.t3 : colors.danger }}>Remove</Text>
                </Pressable>
              </View>
              <TextInput
                style={fieldStyle}
                placeholder="Name"
                placeholderTextColor={colors.t3}
                value={row.name}
                onChangeText={(value) => updateRow(row.key, 'name', value)}
              />
              <TextInput
                style={{ ...fieldStyle, fontSize: 13.5, lineHeight: 19, color: colors.t2 }}
                placeholder="Description"
                placeholderTextColor={colors.t3}
                value={row.desc}
                onChangeText={(value) => updateRow(row.key, 'desc', value)}
              />
            </View>
          ))}
          <PressableScale onPress={addRow} style={{ paddingVertical: 4, alignSelf: 'flex-start' }}>
            <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.sage }}>+ Add language</Text>
          </PressableScale>
        </View>

        {/* Duration / Buffer / Price */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1, gap: 6 }}>
            <SectionLabel text={L.svc_duration} />
            <TextInput style={fieldStyle} placeholder="60" placeholderTextColor={colors.t3} keyboardType="number-pad" value={durationMin} onChangeText={setDurationMin} />
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <SectionLabel text={L.svc_buffer} />
            <TextInput style={fieldStyle} placeholder="0" placeholderTextColor={colors.t3} keyboardType="number-pad" value={bufferMin} onChangeText={setBufferMin} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1, gap: 6 }}>
            <SectionLabel text={L.svc_price} />
            <TextInput style={fieldStyle} placeholder="40" placeholderTextColor={colors.t3} keyboardType="decimal-pad" value={priceMin} onChangeText={setPriceMin} />
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <SectionLabel text="Price max (€)" />
            <TextInput style={fieldStyle} placeholder="80" placeholderTextColor={colors.t3} keyboardType="decimal-pad" value={priceMax} onChangeText={setPriceMax} />
          </View>
        </View>

        {/* AI instructions */}
        <View style={{ gap: 6 }}>
          <SectionLabel text={L.svc_ainotes} />
          <TextInput
            style={{ ...fieldStyle, minHeight: 52, fontSize: 13.5, lineHeight: 19, color: colors.t2, textAlignVertical: 'top' }}
            multiline
            placeholderTextColor={colors.t3}
            value={aiNotes}
            onChangeText={setAiNotes}
          />
        </View>

        {/* Active toggle (edit only — a new service is active by default) */}
        {existing && (
          <PressableScale
            onPress={() => setActive((v) => !v)}
            activeScale={0.99}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 13, paddingHorizontal: 15, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}
          >
            <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx }}>{L.svc_active_toggle}</Text>
            <Toggle on={active} />
          </PressableScale>
        )}

        {hasError && <Text style={{ fontSize: 13.5, color: colors.danger, fontFamily: fonts.body }}>Could not save this service. Try again.</Text>}

        <PressableScale
          testID="save-service"
          onPress={() => void handleSave()}
          disabled={!canSave}
          style={{ paddingVertical: 13, borderRadius: 13, backgroundColor: canSave ? colors.sage : colors.s2, alignItems: 'center' }}
        >
          <Text style={{ fontSize: 14.5, fontFamily: fonts.bodyBold, color: canSave ? colors.bg : colors.t3 }}>{L.save}</Text>
        </PressableScale>
        </Entrance>
      </ScrollView>
    </View>
  );
}

function SectionLabel({ text }: { text: string }) {
  return <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3 }}>{text}</Text>;
}

// The design's pill toggle: sage track + white knob when on, s3 + left knob
// when off. Used across the settings screens. The knob slides and the track
// colour cross-fades on change (see AnimatedToggle).
export function Toggle({ on }: { on: boolean }) {
  return (
    <AnimatedToggle
      on={on}
      width={46}
      height={27}
      knobSize={22}
      padding={2.5}
      trackOn={colors.sage}
      trackOff={colors.s3}
      knobColor={colors.white}
    />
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
