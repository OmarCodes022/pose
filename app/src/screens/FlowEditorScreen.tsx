import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createFlowStep, deleteFlowStep, fetchFlowSteps, updateFlowStep, type FlowStep } from '../api/flow';
import { useApiClient } from '../api/useApiClient';
import { AnimatedToggle, Entrance, PressableScale } from '../components/anim';
import type { SettingsStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';
import { Header } from './ServicesScreen';

// Conversation flow (isFlow), matched 1:1 to the reference: an ordered list
// of step cards (drag handle · numbered Spectral badge · label +
// REQUIRED/OPTIONAL tag · goal subtitle · enable toggle) and a single
// dashed "+ Add a step" affordance. Ordering comes from flow_steps.order;
// the enable toggle writes flow_steps.enabled. Adding a step is revealed
// inline on tap so the default state matches the design. SPEC.md 4.1/10.5.
const L = {
  set_flow: 'Conversation flow',
  flow_add: 'Add a step',
  flow_required: 'Required',
  flow_optional: 'Optional',
  flow_delete_confirm: 'Delete',
} as const;

// The prototype's friendly labels for the canonical step keys. Unknown
// (custom) keys fall back to the raw key.
const FLOW_LABELS: Record<string, string> = {
  greeting: 'Greeting',
  propose_services: 'Propose services',
  lock_service: 'Lock service',
  schedule: 'Schedule',
  collect_details: 'Collect details',
  confirmation_notice: 'Confirmation notice',
};

function labelFor(key: string): string {
  return FLOW_LABELS[key] ?? key;
}

type Nav = NativeStackNavigationProp<SettingsStackParamList, 'FlowEditor'>;

export function FlowEditorScreen() {
  const navigation = useNavigation<Nav>();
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
        <Header title={L.set_flow} onBack={() => navigation.goBack()} insetTop={insets.top} />
      </Entrance>
      {isLoading ? (
        <Entrance style={{ paddingVertical: 48, alignItems: 'center' }}>
          <ActivityIndicator color={colors.sage} />
        </Entrance>
      ) : isError || !data ? (
        <Entrance style={{ paddingVertical: 40, alignItems: 'center' }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load the flow.</Text>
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
          <Text style={{ fontSize: 14.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{labelFor(step.key)}</Text>
          <Text style={{ fontSize: 9.5, fontFamily: fonts.bodyBold, letterSpacing: 0.48, textTransform: 'uppercase', color: step.required ? colors.clay : colors.t3 }}>
            {step.required ? L.flow_required : L.flow_optional}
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
          <Text style={{ fontSize: 11.5, fontFamily: fonts.bodyBold, color: colors.danger }}>{L.flow_delete_confirm}</Text>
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
        <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.sage }}>+ {L.flow_add}</Text>
      </PressableScale>
    );
  }

  return (
    <View style={{ gap: 8, marginTop: 4, padding: 14, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.s1 }}>
      <TextInput style={fieldStyle} placeholder="step key" placeholderTextColor={colors.t3} autoCapitalize="none" value={key} onChangeText={setKey} />
      <TextInput style={fieldStyle} placeholder="Goal" placeholderTextColor={colors.t3} value={goal} onChangeText={setGoal} />
      {hasError && <Text style={{ fontSize: 13.5, color: colors.danger, fontFamily: fonts.body }}>Could not add this step. Try again.</Text>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <PressableScale onPress={() => setIsOpen(false)} style={{ flex: 1, paddingVertical: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line2, alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.t2 }}>Cancel</Text>
        </PressableScale>
        <PressableScale onPress={() => void handleAdd()} disabled={isSubmitting} style={{ flex: 1, paddingVertical: 12, borderRadius: radius.lg, backgroundColor: colors.sage, alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontFamily: fonts.bodyBold, color: colors.bg }}>Add step</Text>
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
