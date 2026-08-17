import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import type { FlowStepInfo } from '../api/conversationDetail';
import { colors, em, fonts, radius } from '../theme';
import { PulseDot } from './anim/PulseDot';

export interface FlowProgressProps {
  steps: FlowStepInfo[];
  currentStep: string | null;
  completedSteps: string[];
}

// Rewritten from the posé conversation flow RAIL (FEATURES_HANDOFF §3): a
// bordered card holding an uppercase kicker + `{n} / {total}` counter, then a
// row of one column per step - each a connector line, an 18px node (done =
// sage ✓, current = amber ring + pulsing dot, pending = hollow) and a label.
// Node/connector states are derived purely from steps/currentStep/completedSteps
// (the prototype's per-conversation demo table is a DEMO construct, ignored).

// Backend step keys -> the existing flow_* i18n label keys.
const LABEL_KEYS: Record<string, string> = {
  greeting: 'flow_greeting',
  propose_services: 'flow_service',
  lock_service: 'flow_service',
  schedule: 'flow_slot',
  collect_details: 'flow_details',
  confirmation_notice: 'flow_confirm',
};

function titleCase(key: string): string {
  return key
    .split('_')
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

export function FlowProgress({ steps, currentStep, completedSteps }: FlowProgressProps): JSX.Element | null {
  const { t } = useTranslation();
  if (steps.length === 0) return null;

  const states = steps.map((step) => {
    const done = completedSteps.includes(step.key);
    const current = !done && step.key === currentStep;
    return { step, done, current };
  });

  const total = states.length;
  const curI = states.findIndex((s) => s.current);
  const counter = `${curI < 0 ? total : curI + 1} / ${total}`;

  return (
    <View
      testID="flow-rail"
      style={{
        marginHorizontal: 12,
        marginTop: 10, // clears the conversation header above so the card never touches it
        marginBottom: 10,
        paddingTop: 10,
        paddingHorizontal: 13,
        paddingBottom: 11,
        borderRadius: radius.card,
        backgroundColor: colors.s1,
        borderWidth: 1,
        borderColor: colors.line,
        gap: 10, // header <-> rail (design: header margin-bottom:10)
      }}
    >
      {/* Header row */}
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Text
          testID="flow-rail-kicker"
          style={{
            fontSize: 9.5,
            fontFamily: fonts.bodyBold,
            letterSpacing: em(9.5, 0.11),
            textTransform: 'uppercase',
            color: colors.t3,
          }}
        >
          {t('flow_rail')}
        </Text>
        <Text
          testID="flow-rail-counter"
          style={{ fontSize: 10, fontFamily: fonts.mono, color: colors.amber }}
        >
          {counter}
        </Text>
      </View>

      {/* Rail: one flex:1 column per step */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        {states.map(({ step, done, current }, i) => {
          // Pending segments use t3 (a solid, legible tone already used for
          // this same "not yet reached" state on the step labels below) -
          // the old colors.s3 is an ~6%-opacity track fill meant for things
          // like toggle backgrounds, and read as almost invisible here.
          const connBg = i === 0 ? 'transparent' : states[i - 1].done ? colors.sage : colors.t3;
          const nodeBg = done ? colors.sage : current ? colors.amberDim : 'transparent';
          const nodeBd = done ? colors.sage : current ? colors.amber : colors.s3;
          const labelKey = LABEL_KEYS[step.key];
          return (
            <View
              key={step.key}
              testID={`flow-step-${step.key}`}
              style={{ flex: 1, position: 'relative', alignItems: 'center', gap: 7 }}
            >
              {/* Connector: spans previous node centre -> this node centre.
                  right:50% + width:100% == the design's left:-50% + width:100%. */}
              <View
                testID={`flow-conn-${step.key}`}
                style={{
                  position: 'absolute',
                  top: 7.5, // (18px node height / 2) - (height below / 2), keeps it centred on the node
                  right: '50%',
                  width: '100%',
                  height: 3,
                  borderRadius: 1.5,
                  backgroundColor: connBg,
                }}
              />
              {/* Node */}
              <View
                testID={`flow-node-${step.key}`}
                style={{
                  zIndex: 1,
                  width: 18,
                  height: 18,
                  borderRadius: radius.round,
                  backgroundColor: nodeBg,
                  borderWidth: 2,
                  borderColor: nodeBd,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {current ? (
                  <PulseDot testID={`flow-dot-${step.key}`} size={7} color={colors.amber} duration={2000} />
                ) : done ? (
                  <Text style={{ fontSize: 9.5, fontFamily: fonts.bodyBold, color: colors.bg }}>✓</Text>
                ) : null}
              </View>
              {/* Label */}
              <Text
                style={{
                  fontSize: 9.5,
                  fontFamily: current ? fonts.bodyBold : fonts.bodySemibold,
                  color: done ? colors.t2 : current ? colors.amber : colors.t3,
                  textAlign: 'center',
                  lineHeight: 11.875,
                }}
              >
                {labelKey ? t(labelKey) : titleCase(step.key)}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
