import type { JSX } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { FlowStepInfo } from '../api/conversationDetail';

export interface FlowProgressProps {
  steps: FlowStepInfo[];
  currentStep: string | null;
  completedSteps: string[];
}

// SPEC.md section 10.2: "✓ service · ✓ créneau · ⏳ détails" - a compact
// at-a-glance readout of where the booking flow is for this conversation.
const STEP_LABELS: Record<string, string> = {
  greeting: 'Accueil',
  propose_services: 'Service',
  lock_service: 'Service',
  schedule: 'Créneau',
  collect_details: 'Détails',
  confirmation_notice: 'Confirmation',
};

function labelFor(key: string): string {
  if (STEP_LABELS[key]) return STEP_LABELS[key];
  return key
    .split('_')
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

export function FlowProgress({ steps, currentStep, completedSteps }: FlowProgressProps): JSX.Element | null {
  if (steps.length === 0) return null;

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.container}>
      {steps.map((step, index) => {
        const isDone = completedSteps.includes(step.key);
        const isCurrent = !isDone && step.key === currentStep;
        return (
          <View key={step.key} style={styles.stepRow}>
            {index > 0 && <Text style={styles.separator}>·</Text>}
            <View style={[styles.chip, isCurrent && styles.chipCurrent]}>
              <Text style={[styles.label, isDone && styles.labelDone, isCurrent && styles.labelCurrent, !isDone && !isCurrent && styles.labelPending]}>
                {isDone ? '✓ ' : isCurrent ? '⏳ ' : ''}
                {labelFor(step.key)}
              </Text>
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 6,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  separator: {
    color: '#666666',
    fontSize: 13,
  },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  chipCurrent: {
    backgroundColor: '#0a84ff',
  },
  label: {
    fontSize: 13,
  },
  labelDone: {
    color: '#000000',
  },
  labelCurrent: {
    color: '#ffffff',
    fontWeight: '600',
  },
  labelPending: {
    color: '#666666',
  },
});
