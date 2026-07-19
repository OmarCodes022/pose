import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Button, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { createFlowStep, fetchFlowSteps, updateFlowStep, type FlowStep } from '../api/flow';
import { useApiClient } from '../api/useApiClient';

// SPEC.md section 4.1 / 10.5: reorder/edit/add/disable the
// conversation flow steps, per-language instructions. Instructions
// are edited one language at a time (a language selector picks which
// key of the instructions object is being edited) rather than a grid
// of every whitelisted language at once - simpler to use, and a
// provider only needs to fill in the languages they actually serve.
export function FlowEditorScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['flow-steps'];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchFlowSteps(client),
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
        <Text>Could not load the flow.</Text>
      </View>
    );
  }

  const sorted = [...data].sort((a, b) => a.order - b.order);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {sorted.map((step, index) => (
        <StepRow
          key={step.step_id}
          step={step}
          previousStep={index > 0 ? sorted[index - 1] : undefined}
          nextStep={index < sorted.length - 1 ? sorted[index + 1] : undefined}
          client={client}
          onChanged={invalidate}
        />
      ))}
      <AddStepForm client={client} onChanged={invalidate} />
    </ScrollView>
  );
}

function StepRow({
  step,
  previousStep,
  nextStep,
  client,
  onChanged,
}: {
  step: FlowStep;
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

  async function handleToggleEnabled(value: boolean) {
    setIsSubmitting(true);
    try {
      await updateFlowStep(client, step.step_id, { enabled: value });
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
    <View style={[styles.row, !step.enabled && styles.rowDisabled]}>
      <View style={styles.rowHeader}>
        <Text style={styles.stepKey}>{step.key}</Text>
        <Switch testID={`step-enabled-${step.step_id}`} value={step.enabled} onValueChange={(v) => void handleToggleEnabled(v)} disabled={isSubmitting} />
      </View>
      {step.goal && <Text style={styles.stepGoal}>{step.goal}</Text>}
      <View style={styles.moveRow}>
        <Button title="Move up" onPress={() => void handleMove(previousStep)} disabled={isSubmitting || !previousStep} />
        <Button title="Move down" onPress={() => void handleMove(nextStep)} disabled={isSubmitting || !nextStep} />
        <Button title={isExpanded ? 'Close' : 'Edit'} onPress={() => setIsExpanded((v) => !v)} />
      </View>

      {isExpanded && (
        <View style={styles.editForm}>
          <Text style={styles.label}>Goal</Text>
          <TextInput style={styles.input} value={goal} onChangeText={setGoal} />
          <Text style={styles.label}>Instructions language</Text>
          <TextInput style={styles.input} value={instructionLang} onChangeText={setInstructionLang} placeholder="fr" />
          <Text style={styles.label}>Instructions</Text>
          <TextInput style={styles.textArea} multiline value={instructionText} onChangeText={setInstructionText} />
          <View style={styles.switchRow}>
            <Text style={styles.label}>Required</Text>
            <Switch value={required} onValueChange={setRequired} />
          </View>
          <Button title="Save" onPress={() => void handleSaveEdit()} disabled={isSubmitting} />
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
    <View style={styles.addForm}>
      <Text style={styles.sectionTitle}>Add a step</Text>
      <TextInput style={styles.input} placeholder="step key" value={key} onChangeText={setKey} />
      <TextInput style={styles.input} placeholder="Goal" value={goal} onChangeText={setGoal} />
      {hasError && <Text style={styles.error}>Could not add this step. Try again.</Text>}
      <Button title="Add step" onPress={() => void handleAdd()} disabled={isSubmitting} />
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
  row: {
    gap: 6,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepKey: {
    fontSize: 16,
    fontWeight: '600',
  },
  stepGoal: {
    fontSize: 14,
    color: '#666666',
  },
  moveRow: {
    flexDirection: 'row',
    gap: 8,
  },
  editForm: {
    gap: 6,
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e0e0e0',
  },
  label: {
    fontSize: 13,
    color: '#666666',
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
  addForm: {
    gap: 8,
    marginTop: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
});
