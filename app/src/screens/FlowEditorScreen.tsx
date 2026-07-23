import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createFlowStep, fetchFlowSteps, updateFlowStep, type FlowStep } from '../api/flow';
import { useApiClient } from '../api/useApiClient';
import type { SettingsStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';
import { Header } from './ServicesScreen';
import { Toggle } from './ServiceEditScreen';

// Conversation flow editor, ported from the posé prototype (isFlow
// screen): an ordered list of step cards with a drag handle, a numbered
// Spectral badge, the step label + Required/Optional tag + goal, and an
// enable toggle. SPEC.md 4.1/10.5. The prototype is display-only; we keep
// the real reorder / edit / add controls (styled to the theme).
const L = {
  set_flow: 'Conversation flow',
  flow_add: 'Add a step',
  flow_required: 'Required',
  flow_optional: 'Optional',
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
      <Header title={L.set_flow} onBack={() => navigation.goBack()} insetTop={insets.top} />
      {isLoading ? (
        <View style={{ paddingVertical: 48, alignItems: 'center' }}>
          <ActivityIndicator color={colors.sage} />
        </View>
      ) : isError || !data ? (
        <View style={{ paddingVertical: 40, alignItems: 'center' }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load the flow.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 24 + insets.bottom, gap: 9 }} showsVerticalScrollIndicator={false}>
          {[...data]
            .sort((a, b) => a.order - b.order)
            .map((step, index, sorted) => (
              <StepRow
                key={step.step_id}
                step={step}
                num={index + 1}
                previousStep={index > 0 ? sorted[index - 1] : undefined}
                nextStep={index < sorted.length - 1 ? sorted[index + 1] : undefined}
                client={client}
                onChanged={invalidate}
              />
            ))}
          <AddStepForm client={client} onChanged={invalidate} />
        </ScrollView>
      )}
    </View>
  );
}

function StepRow({
  step,
  num,
  previousStep,
  nextStep,
  client,
  onChanged,
}: {
  step: FlowStep;
  num: number;
  previousStep: FlowStep | undefined;
  nextStep: FlowStep | undefined;
  client: ReturnType<typeof useApiClient>;
  onChanged: () => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [goal, setGoal] = useState(step.goal ?? '');
  const [instructionLang, setInstructionLang] = useState(Object.keys(step.instructions)[0] ?? 'fr');
  const [instructionText, setInstructionText] = useState(step.instructions[instructionLang] ?? '');
  const [required, setRequired] = useState(step.required);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleMove(target: FlowStep | undefined) {
    if (!target) return;
    setIsSubmitting(true);
    try {
      await Promise.all([
        updateFlowStep(client, step.step_id, { order: target.order }),
        updateFlowStep(client, target.step_id, { order: step.order }),
      ]);
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleToggleEnabled() {
    setIsSubmitting(true);
    try {
      await updateFlowStep(client, step.step_id, { enabled: !step.enabled });
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSaveEdit() {
    setIsSubmitting(true);
    try {
      await updateFlowStep(client, step.step_id, {
        goal: goal.trim(),
        instructions: { ...step.instructions, [instructionLang]: instructionText },
        required,
      });
      onChanged();
      setIsExpanded(false);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, opacity: step.enabled ? 1 : 0.5 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14 }}>
        {/* Drag handle (decorative — reorder is via the controls below) */}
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
        <Pressable testID={`step-enabled-${step.step_id}`} onPress={() => void handleToggleEnabled()} disabled={isSubmitting}>
          <FlowToggle on={step.enabled} />
        </Pressable>
      </View>

      {/* Reorder / edit controls (functional additions beyond the prototype) */}
      <View style={{ flexDirection: 'row', gap: 14, paddingHorizontal: 14, paddingBottom: 12 }}>
        <ControlButton label="Move up" onPress={() => void handleMove(previousStep)} disabled={isSubmitting || !previousStep} />
        <ControlButton label="Move down" onPress={() => void handleMove(nextStep)} disabled={isSubmitting || !nextStep} />
        <ControlButton label={isExpanded ? 'Close' : 'Edit'} onPress={() => setIsExpanded((v) => !v)} />
      </View>

      {isExpanded && (
        <View style={{ gap: 8, paddingHorizontal: 14, paddingBottom: 14, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 }}>
          <FieldLabel text="Goal" />
          <TextInput style={fieldStyle} value={goal} placeholderTextColor={colors.t3} onChangeText={setGoal} />
          <FieldLabel text="Instructions language" />
          <TextInput style={fieldStyle} value={instructionLang} placeholder="fr" placeholderTextColor={colors.t3} autoCapitalize="none" onChangeText={setInstructionLang} />
          <FieldLabel text="Instructions" />
          <TextInput style={{ ...fieldStyle, minHeight: 60, textAlignVertical: 'top' }} multiline value={instructionText} placeholderTextColor={colors.t3} onChangeText={setInstructionText} />
          <Pressable onPress={() => setRequired((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 }}>
            <FieldLabel text="Required" />
            <Toggle on={required} />
          </Pressable>
          <Pressable
            onPress={() => void handleSaveEdit()}
            disabled={isSubmitting}
            style={{ paddingVertical: 12, borderRadius: radius.lg, backgroundColor: colors.sage, alignItems: 'center', marginTop: 2 }}
          >
            <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: colors.bg }}>Save</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function AddStepForm({ client, onChanged }: { client: ReturnType<typeof useApiClient>; onChanged: () => void }) {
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
      onChanged();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ gap: 8, marginTop: 4 }}>
      <TextInput style={fieldStyle} placeholder="step key" placeholderTextColor={colors.t3} autoCapitalize="none" value={key} onChangeText={setKey} />
      <TextInput style={fieldStyle} placeholder="Goal" placeholderTextColor={colors.t3} value={goal} onChangeText={setGoal} />
      {hasError && <Text style={{ fontSize: 13.5, color: colors.danger, fontFamily: fonts.body }}>Could not add this step. Try again.</Text>}
      <Pressable
        onPress={() => void handleAdd()}
        disabled={isSubmitting}
        style={{ paddingVertical: 13, borderRadius: radius.xl, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line2, alignItems: 'center' }}
      >
        <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.sage }}>+ {L.flow_add}</Text>
      </Pressable>
    </View>
  );
}

// The design's flow toggle: a slightly smaller pill than the settings one.
function FlowToggle({ on }: { on: boolean }) {
  return (
    <View style={{ width: 42, height: 25, borderRadius: 13, backgroundColor: on ? colors.sage : colors.s3, padding: 2.5, flexDirection: 'row', justifyContent: on ? 'flex-end' : 'flex-start' }}>
      <View style={{ width: 20, height: 20, borderRadius: radius.round, backgroundColor: colors.white }} />
    </View>
  );
}

function ControlButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6}>
      <Text style={{ fontSize: 12.5, fontFamily: fonts.bodySemibold, color: disabled ? colors.t3 : colors.sage }}>{label}</Text>
    </Pressable>
  );
}

function FieldLabel({ text }: { text: string }) {
  return <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3 }}>{text}</Text>;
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
