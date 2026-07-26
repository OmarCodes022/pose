import type { JSX } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { FlowStepInfo } from '../api/conversationDetail';
import { PulseView } from './anim';
import { colors, fonts } from '../theme';

export interface FlowProgressProps {
  steps: FlowStepInfo[];
  currentStep: string | null;
  completedSteps: string[];
}

// Ported 1:1 from the posé conversation header's flow chip strip: a
// horizontal row of chips, one per step, marked ✓ done (sage) / • current
// (amber, tinted pill) / ○ pending (t3). English L.flow_* labels.
const STEP_LABELS: Record<string, string> = {
  greeting: 'Greeting',
  propose_services: 'Service',
  lock_service: 'Service',
  schedule: 'Slot',
  collect_details: 'Details',
  confirmation_notice: 'Confirm',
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
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      // A horizontal ScrollView otherwise stretches to fill the column's
      // vertical space; flexGrow:0 makes it hug its content height so it stays
      // a thin progress bar under the header.
      style={{ flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingBottom: 10 }}
    >
      {steps.map((step) => {
        const isDone = completedSteps.includes(step.key);
        const isCurrent = !isDone && step.key === currentStep;
        const mark = isDone ? '✓' : isCurrent ? '•' : '○';
        const color = isDone ? colors.sage : isCurrent ? colors.amber : colors.t3;
        return (
          <View
            key={step.key}
            testID={`flow-step-${step.key}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
              paddingVertical: 4,
              paddingHorizontal: 9,
              borderRadius: 9,
              backgroundColor: isCurrent ? colors.amberDim : 'transparent',
            }}
          >
            {isCurrent ? (
              <PulseView period={1600}>
                <Text style={{ fontSize: 11, color }}>{mark}</Text>
              </PulseView>
            ) : (
              <Text style={{ fontSize: 11, color }}>{mark}</Text>
            )}
            <Text style={{ fontSize: 11.5, fontFamily: fonts.bodySemibold, color }}>{labelFor(step.key)}</Text>
          </View>
        );
      })}
    </ScrollView>
  );
}
