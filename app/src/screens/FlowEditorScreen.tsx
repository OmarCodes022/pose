import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createFlowStep, deleteFlowStep, fetchFlowSteps, updateFlowStep, type FlowStep } from '../api/flow';
import { useApiClient } from '../api/useApiClient';
import { AnimatedToggle, Entrance, PressableScale } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import '../i18n';
import { colors, fonts, radius } from '../theme';

// Conversation flow (isFlow), matched 1:1 to the reference: an ordered list
// of step cards (drag handle · numbered Spectral badge · label +
// REQUIRED/OPTIONAL tag · goal subtitle · enable toggle) and a single
// dashed "+ Add a step" affordance. Ordering comes from flow_steps.order;
// the enable toggle writes flow_steps.enabled. Adding a step is revealed
// inline on tap so the default state matches the design. SPEC.md 4.1/10.5.
// Copy comes from the i18n resources (design flow_*/fs_* keys plus app_*).

// The design's friendly labels (fs_* keys) for the canonical step keys.
// Unknown (custom) keys fall back to the raw key.
const FLOW_LABEL_KEYS: Record<string, string> = {
  greeting: 'fs_greeting',
  propose_services: 'fs_propose',
  lock_service: 'fs_lock',
  schedule: 'fs_schedule',
  collect_details: 'fs_details',
  confirmation_notice: 'fs_confirm',
};

function labelFor(key: string, t: TFunction): string {
  const labelKey = FLOW_LABEL_KEYS[key];
  return labelKey ? t(labelKey) : key;
}

export function FlowEditorScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['flow-steps'];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchFlowSteps(client),
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey });

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <Entrance>
        <ScreenHeader title={t('set_flow')} />
      </Entrance>
      {isLoading ? (
        <Entrance style={{ paddingVertical: 48, alignItems: 'center' }}>
          <ActivityIndicator color={colors.sage} />
        </Entrance>
      ) : isError || !data ? (
        <Entrance style={{ paddingVertical: 40, alignItems: 'center' }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>{t('app_err_load_flow')}</Text>
        </Entrance>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 24 + insets.bottom, gap: 9 }} showsVerticalScrollIndicator={false}>
          {[...data]
            .sort((a, b) => a.order - b.order)
            .map((step, index) => (
              <Entrance key={step.step_id} delay={index * 50}>
                <StepRow step={step} num={index + 1} client={client} onChanged={invalidate} />
              </Entrance>
            ))}
          <Entrance delay={data.length * 50 + 30}>
            <AddStep client={client} onChanged={invalidate} />
          </Entrance>
        </ScrollView>
      )}
    </View>
  );
}

function StepRow({
  step,
  num,
  client,
  onChanged,
}: {
  step: FlowStep;
  num: number;
  client: ReturnType<typeof useApiClient>;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Two-tap delete: the first tap arms it (× turns into "Delete"), the second
  // confirms - so a step is never removed by an accidental single tap.
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function handleToggleEnabled() {
    setIsSubmitting(true);
    try {
      await updateFlowStep(client, step.step_id, { enabled: !step.enabled });
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete() {
    setIsSubmitting(true);
    try {
      await deleteFlowStep(client, step.step_id);
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, opacity: step.enabled ? 1 : 0.5 }}>
      {/* Drag handle — decorative; reorder-by-drag needs a gesture list (TODO). */}
      <View style={{ gap: 3 }}>
        <View style={{ width: 13, height: 2, borderRadius: 1, backgroundColor: colors.t3 }} />
        <View style={{ width: 13, height: 2, borderRadius: 1, backgroundColor: colors.t3 }} />
        <View style={{ width: 13, height: 2, borderRadius: 1, backgroundColor: colors.t3 }} />
      </View>
      <View style={{ width: 25, height: 25, borderRadius: radius.round, backgroundColor: colors.s2, borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: fonts.serifSemibold, fontSize: 12.5, color: colors.t2 }}>{num}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Text style={{ fontSize: 14.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{labelFor(step.key, t)}</Text>
          <Text style={{ fontSize: 9.5, fontFamily: fonts.bodyBold, letterSpacing: 0.48, textTransform: 'uppercase', color: step.required ? colors.clay : colors.t3 }}>
            {step.required ? t('flow_required') : t('flow_optional')}
          </Text>
        </View>
        {step.goal ? <Text style={{ fontSize: 12, color: colors.t3, marginTop: 2, fontFamily: fonts.body }}>{step.goal}</Text> : null}
      </View>
      <PressableScale testID={`step-enabled-${step.step_id}`} onPress={() => void handleToggleEnabled()} disabled={isSubmitting} activeScale={0.9} hitSlop={6}>
        <FlowToggle on={step.enabled} />
      </PressableScale>
      {confirmDelete ? (
        <PressableScale
          testID={`step-delete-confirm-${step.step_id}`}
          onPress={() => void handleDelete()}
          disabled={isSubmitting}
          hitSlop={6}
          style={{ paddingVertical: 5, paddingHorizontal: 9, borderRadius: 8, backgroundColor: 'rgba(229,143,130,0.14)', borderWidth: 1, borderColor: colors.danger }}
        >
          <Text style={{ fontSize: 11.5, fontFamily: fonts.bodyBold, color: colors.danger }}>{t('app_flow_delete')}</Text>
        </PressableScale>
      ) : (
        <PressableScale
          testID={`step-delete-${step.step_id}`}
          onPress={() => setConfirmDelete(true)}
          disabled={isSubmitting}
          hitSlop={6}
          activeScale={0.9}
          style={{ width: 26, height: 26, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ fontSize: 17, color: colors.t3 }}>×</Text>
        </PressableScale>
      )}
    </View>
  );
}

// The dashed "+ Add a step" affordance. Tapping it reveals a compact inline
// form (default state stays collapsed → matches the reference); submitting
// creates a real flow_step.
function AddStep({ client, onChanged }: { client: ReturnType<typeof useApiClient>; onChanged: () => void }) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [key, setKey] = useState('');
  const [goal, setGoal] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);

  async function handleAdd() {
    if (!key.trim()) return;
    setIsSubmitting(true);
    setHasError(false);
    try {
      await createFlowStep(client, { key: key.trim(), goal: goal.trim() || undefined });
      setKey('');
      setGoal('');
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
        style={{ paddingVertical: 13, borderRadius: 13, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line2, alignItems: 'center', marginTop: 4 }}
      >
        <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.sage }}>+ {t('flow_add')}</Text>
      </PressableScale>
    );
  }

  return (
    <View style={{ gap: 8, marginTop: 4, padding: 14, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.s1 }}>
      <TextInput style={fieldStyle} placeholder={t('app_step_key_ph')} placeholderTextColor={colors.t3} autoCapitalize="none" value={key} onChangeText={setKey} />
      <TextInput style={fieldStyle} placeholder={t('app_step_goal_ph')} placeholderTextColor={colors.t3} value={goal} onChangeText={setGoal} />
      {hasError && <Text style={{ fontSize: 13.5, color: colors.danger, fontFamily: fonts.body }}>{t('app_err_add_step')}</Text>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <PressableScale onPress={() => setIsOpen(false)} style={{ flex: 1, paddingVertical: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line2, alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.t2 }}>{t('cancel')}</Text>
        </PressableScale>
        <PressableScale onPress={() => void handleAdd()} disabled={isSubmitting} style={{ flex: 1, paddingVertical: 12, borderRadius: radius.lg, backgroundColor: colors.sage, alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontFamily: fonts.bodyBold, color: colors.bg }}>{t('app_add_step_cta')}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

// The design's flow toggle: a slightly smaller pill than the settings one,
// with the same animated knob slide + track cross-fade.
function FlowToggle({ on }: { on: boolean }) {
  return (
    <AnimatedToggle
      on={on}
      width={42}
      height={25}
      knobSize={20}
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
