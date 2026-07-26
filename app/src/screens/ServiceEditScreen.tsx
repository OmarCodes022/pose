import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createService, deleteService, fetchServices, updateService, type Service, type ServiceLabel } from '../api/services';
import { fetchTenantSettings, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { AnimatedToggle, Entrance, PressableScale } from '../components/anim';
import type { SettingsStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';
import { Header } from './ServicesScreen';

// Service create/edit form, ported 1:1 from the posé prototype (isServiceEdit
// screen): a NAME & DESCRIPTION block with a per-language [FR] badge, a single
// Duration / Buffer / Price row, an AI-instructions box, an Active toggle and
// a sage Save button (plus a Save action in the header). SPEC.md 10.5 keeps
// per-language labels: the badge cycles the tenant's configured languages
// (real services.labels + tenant.languages), editing one language at a time.
// No serviceId in route params = create; one = edit.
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
  svc_delete: 'Delete service',
  svc_delete_confirm: 'Tap again to delete',
  svc_delete_blocked: 'This service has bookings and can’t be deleted. Turn it off (Active) instead.',
} as const;

type Label = { name: string; desc: string };

// Which languages the badge cycles: the tenant's configured set, plus any
// language the service already has a label for (so existing data is never
// hidden), with the tenant default first. Falls back to the service's own
// languages, then 'fr', so the form always has at least one language.
function resolveLanguages(tenant: TenantSettings | undefined, existing: Service | undefined): string[] {
  const merged: string[] = [];
  for (const lang of tenant?.languages ?? []) if (!merged.includes(lang)) merged.push(lang);
  for (const lang of existing ? Object.keys(existing.labels) : []) if (!merged.includes(lang)) merged.push(lang);
  if (merged.length === 0) merged.push(tenant?.default_language ?? 'fr');
  const def = tenant?.default_language;
  if (def && merged.includes(def)) return [def, ...merged.filter((lang) => lang !== def)];
  return merged;
}

function labelMapFromService(langs: string[], existing: Service | undefined): Record<string, Label> {
  const map: Record<string, Label> = {};
  for (const lang of langs) {
    const label = existing?.labels[lang];
    map[lang] = { name: label?.name ?? '', desc: label?.desc ?? '' };
  }
  return map;
}

function labelsFromMap(map: Record<string, Label>): Record<string, ServiceLabel> {
  const labels: Record<string, ServiceLabel> = {};
  for (const [lang, label] of Object.entries(map)) {
    if (!label.name.trim()) continue;
    labels[lang] = { name: label.name.trim(), desc: label.desc.trim() };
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

  const { data: services, isLoading: servicesLoading } = useQuery({
    queryKey: ['services', 'all'],
    queryFn: () => fetchServices(client, true),
  });
  const { data: tenant, isLoading: tenantLoading } = useQuery({
    queryKey: ['tenant'],
    queryFn: () => fetchTenantSettings(client),
  });

  const existing = serviceId ? services?.find((service) => service.service_id === serviceId) : undefined;
  const isLoading = servicesLoading || tenantLoading;

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.s0, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.sage} />
      </View>
    );
  }

  if (serviceId && !existing) {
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
      languages={resolveLanguages(tenant, existing)}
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
  languages,
  client,
  insets,
  onBack,
  onSaved,
}: {
  existing: Service | undefined;
  languages: string[];
  client: ReturnType<typeof useApiClient>;
  insets: { top: number; bottom: number };
  onBack: () => void;
  onSaved: () => void;
}) {
  const [labelMap, setLabelMap] = useState<Record<string, Label>>(() => labelMapFromService(languages, existing));
  const [langIndex, setLangIndex] = useState(0);
  const [durationMin, setDurationMin] = useState(existing ? String(existing.duration_min) : '');
  const [bufferMin, setBufferMin] = useState(existing ? String(existing.buffer_min) : '0');
  const [priceMin, setPriceMin] = useState(
    existing?.price_min !== null && existing?.price_min !== undefined ? String(existing.price_min) : '',
  );
  const [aiNotes, setAiNotes] = useState(existing?.ai_notes ?? '');
  const [active, setActive] = useState(existing?.active ?? true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const currentLang = languages[langIndex] ?? languages[0];
  const currentLabel = labelMap[currentLang] ?? { name: '', desc: '' };

  function updateLabel(field: keyof Label, value: string) {
    setLabelMap((current) => ({ ...current, [currentLang]: { ...current[currentLang], [field]: value } }));
  }

  function cycleLanguage() {
    if (languages.length < 2) return;
    setLangIndex((index) => (index + 1) % languages.length);
  }

  async function handleSave() {
    setIsSubmitting(true);
    setHasError(false);
    try {
      // price_max is not surfaced in this form (the design has a single price
      // field); on update we omit it so any existing range is preserved.
      const fields = {
        labels: labelsFromMap(labelMap),
        duration_min: Number(durationMin),
        buffer_min: bufferMin ? Number(bufferMin) : 0,
        price_min: priceMin ? Number(priceMin) : undefined,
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

  async function handleDelete() {
    if (!existing) return;
    setIsSubmitting(true);
    setDeleteError(null);
    try {
      await deleteService(client, existing.service_id);
      onSaved();
    } catch {
      // Most likely a 409: the service has bookings and can't be hard-deleted.
      setDeleteError(L.svc_delete_blocked);
      setConfirmDelete(false);
    } finally {
      setIsSubmitting(false);
    }
  }

  const canSave =
    durationMin.trim().length > 0 &&
    Object.values(labelMap).some((label) => label.name.trim().length > 0) &&
    !isSubmitting;

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <Entrance>
        <Header
          title={existing ? L.svc_edit : L.svc_new}
          onBack={onBack}
          insetTop={insets.top}
          right={
            <PressableScale
              testID="save-service-header"
              onPress={() => void handleSave()}
              disabled={!canSave}
              baseOpacity={canSave ? 1 : 0.999}
              style={{ paddingVertical: 6, paddingHorizontal: 8 }}
            >
              <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: canSave ? colors.sage : colors.t3 }}>{L.save}</Text>
            </PressableScale>
          }
        />
      </Entrance>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 24 + insets.bottom }} showsVerticalScrollIndicator={false}>
        <Entrance style={{ gap: 16 }} delay={60}>
          {/* Name & description — one language at a time, switched by the badge (SPEC.md 10.5) */}
          <View style={{ gap: 7 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <SectionLabel text={L.svc_labels} />
              <LanguageBadge lang={currentLang} onPress={cycleLanguage} switchable={languages.length > 1} />
            </View>
            <TextInput
              style={fieldStyle}
              placeholder="Name"
              placeholderTextColor={colors.t3}
              value={currentLabel.name}
              onChangeText={(value) => updateLabel('name', value)}
            />
            <TextInput
              style={{ ...fieldStyle, fontSize: 13.5, lineHeight: 19, color: colors.t2, minHeight: 52, textAlignVertical: 'top' }}
              placeholder="Description"
              placeholderTextColor={colors.t3}
              multiline
              value={currentLabel.desc}
              onChangeText={(value) => updateLabel('desc', value)}
            />
          </View>

          {/* Duration / Buffer / Price — one row of three (design isServiceEdit) */}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1, gap: 6 }}>
              <SectionLabel text={L.svc_duration} />
              <TextInput style={fieldStyle} placeholder="60" placeholderTextColor={colors.t3} keyboardType="number-pad" value={durationMin} onChangeText={setDurationMin} />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <SectionLabel text={L.svc_buffer} />
              <TextInput style={fieldStyle} placeholder="0" placeholderTextColor={colors.t3} keyboardType="number-pad" value={bufferMin} onChangeText={setBufferMin} />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <SectionLabel text={L.svc_price} />
              <TextInput style={fieldStyle} placeholder="70" placeholderTextColor={colors.t3} keyboardType="decimal-pad" value={priceMin} onChangeText={setPriceMin} />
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

          {/* Delete only exists when editing an existing service. Two-tap
              confirm; a service with bookings can't be hard-deleted (409) - we
              surface that and point the user at the Active toggle instead. */}
          {existing && (
            <View style={{ marginTop: 6, gap: 8 }}>
              {deleteError && <Text style={{ fontSize: 13, color: colors.danger, fontFamily: fonts.body }}>{deleteError}</Text>}
              <PressableScale
                testID="delete-service"
                onPress={() => (confirmDelete ? void handleDelete() : setConfirmDelete(true))}
                disabled={isSubmitting}
                style={{ paddingVertical: 13, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.danger, alignItems: 'center' }}
              >
                <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: colors.danger }}>
                  {confirmDelete ? L.svc_delete_confirm : L.svc_delete}
                </Text>
              </PressableScale>
            </View>
          )}
        </Entrance>
      </ScrollView>
    </View>
  );
}

function SectionLabel({ text }: { text: string }) {
  return <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3 }}>{text}</Text>;
}

// The design's language chip beside the section label: uppercase lang code in
// clay on a clay-dim pill. Tapping it cycles to the next configured language
// so each language's name/description can be edited (SPEC.md 10.5).
function LanguageBadge({ lang, onPress, switchable }: { lang: string; onPress: () => void; switchable: boolean }) {
  return (
    <PressableScale testID="lang-badge" onPress={onPress} disabled={!switchable} activeScale={0.9}>
      <Text
        style={{
          fontSize: 10,
          fontFamily: fonts.bodyBold,
          color: colors.clay,
          backgroundColor: colors.clayDim,
          paddingVertical: 2,
          paddingHorizontal: 7,
          borderRadius: 6,
          overflow: 'hidden',
          textTransform: 'uppercase',
        }}
      >
        {lang}
      </Text>
    </PressableScale>
  );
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
