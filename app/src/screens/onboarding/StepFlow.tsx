import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { fetchFlowSteps, updateFlowStep } from '../../api/flow';
import { useApiClient } from '../../api/useApiClient';
import { AnimatedToggle } from '../../components/anim';
import { colors, fonts, radius } from '../../theme';
import { useFlowLabels, useOnboardingCopy } from './copy';
import { BackSkipRow, CustomizeButton, PrimaryButton, StepIntro, StepLoading, StepLoadError } from './shared';

// Step 6 - Conversation flow: the tenant's real AI script steps, numbered,
// in order. Customize reveals a per-step enable toggle (40x24 track, 19px
// knob, .18s - the design's exact pill); a disabled step dims to .5 and
// the AI skips it. A fresh tenant is seeded with 5 canonical steps by the
// backend; the list renders whatever the tenant really has.

export function StepFlow({ onNext, onBack, onSkip }: { onNext: () => void; onBack: () => void; onSkip: () => void }) {
  const L = useOnboardingCopy();
  const FLOW_LABELS = useFlowLabels();
  const client = useApiClient();
  const queryClient = useQueryClient();
  // Same key as the real FlowEditor screen.
  const { data, isLoading, isError } = useQuery({ queryKey: ['flow-steps'], queryFn: () => fetchFlowSteps(client) });

  const [customizing, setCustomizing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const steps = [...(data ?? [])].sort((a, b) => a.order - b.order);

  async function toggle(stepId: string, enabled: boolean) {
    setError(null);
    try {
      await updateFlowStep(client, stepId, { enabled: !enabled });
      void queryClient.invalidateQueries({ queryKey: ['flow-steps'] });
    } catch {
      setError(L.flow_update_error);
    }
  }

  return (
    <>
      <View style={{ flex: 1, paddingTop: 20 }}>
        <StepIntro kicker={L.flow_kicker} title={L.flow_title} why={L.flow_why} />

        {isLoading ? (
          <StepLoading />
        ) : isError ? (
          <StepLoadError text={L.load_flow_error} />
        ) : (
          <View style={{ marginTop: 18, gap: 8 }}>
            {steps.map((step, index) => (
              <View
                key={step.step_id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingVertical: 12,
                  paddingHorizontal: 14,
                  borderRadius: radius.cardSm,
                  backgroundColor: colors.s1,
                  borderWidth: 1,
                  borderColor: colors.line,
                  opacity: step.enabled ? 1 : 0.5,
                }}
              >
                <View style={{ width: 22, height: 22, borderRadius: radius.round, backgroundColor: colors.sageDim, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11.5, color: colors.sage }}>{index + 1}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.tx }}>{FLOW_LABELS[step.key] ?? step.key}</Text>
                  {step.goal ? (
                    <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.t3, marginTop: 2, lineHeight: 12 * 1.4 }}>{step.goal}</Text>
                  ) : null}
                </View>
                {customizing && (
                  <AnimatedToggle
                    testID={`flow-toggle-${step.step_id}`}
                    value={step.enabled}
                    onPress={() => void toggle(step.step_id, step.enabled)}
                    width={40}
                    height={24}
                    knobSize={19}
                    padding={2.5}
                    onColor={colors.sage}
                    offColor={colors.s3}
                  />
                )}
              </View>
            ))}
          </View>
        )}

        {error && <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.danger, marginTop: 14 }}>{error}</Text>}
      </View>

      {customizing ? (
        <PrimaryButton label={L.continue} onPress={onNext} />
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <PrimaryButton flex label={L.looks_good} onPress={onNext} />
          <CustomizeButton onPress={() => setCustomizing(true)} />
        </View>
      )}
      <BackSkipRow onBack={onBack} onSkip={onSkip} />
    </>
  );
}
