import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { fetchServices, updateService } from '../../api/services';
import { fetchTenantSettings, updateTenantSettings } from '../../api/tenant';
import { useApiClient } from '../../api/useApiClient';
import { colors, fonts, radius } from '../../theme';
import { useOnboardingCopy } from './copy';
import { BackSkipRow, CustomizeButton, OptionPill, PrimaryButton, StepIntro } from './shared';

// Step 5 - Booking rules: Buffer between visits (0/15/30 min) and
// Reconfirm before slot (30/45/60/120 min), each with its plain-language
// explanation. Customize reveals the inline segmented pickers (the design
// keeps them hidden until asked; once revealed the footer collapses to a
// single Continue).
//
// Persistence: Reconfirm writes tenant.confirmation_window_min. Buffer has
// no tenant-level column - buffer_min lives on each service - so a pick is
// applied to every existing service (none exist on a fresh tenant, in
// which case the pick only survives this session; honest gap, reported).

const BUFFER_OPTS = [0, 15, 30] as const;
const RECONFIRM_OPTS = [30, 45, 60, 120] as const;

function RuleCard({
  label,
  help,
  value,
  options,
  customizing,
  onPick,
  idPrefix,
}: {
  label: string;
  help: string;
  value: number;
  options: readonly number[];
  customizing: boolean;
  onPick: (value: number) => void;
  idPrefix: string;
}) {
  const L = useOnboardingCopy();
  const optionLabel = (v: number): string => (v === 0 ? L.rule_none : `${v} ${L.unit_min}`);
  return (
    <View style={{ padding: 13, paddingHorizontal: 14, borderRadius: radius.card, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12 }}>
        <Text style={{ flex: 1, fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.tx }}>{label}</Text>
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13.5, color: colors.sage, fontVariant: ['tabular-nums'] }}>{optionLabel(value)}</Text>
      </View>
      <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.t3, lineHeight: 12 * 1.45, marginTop: 5 }}>{help}</Text>
      {customizing && (
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
          {options.map((option) => (
            <OptionPill
              key={option}
              testID={`${idPrefix}-${option}`}
              label={optionLabel(option)}
              on={option === value}
              onPress={() => onPick(option)}
              padV={8}
              rad={9}
              size={12}
            />
          ))}
        </View>
      )}
    </View>
  );
}

export function StepRules({ onNext, onBack, onSkip }: { onNext: () => void; onBack: () => void; onSkip: () => void }) {
  const L = useOnboardingCopy();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  const { data: services } = useQuery({ queryKey: ['services', 'all'], queryFn: () => fetchServices(client, true) });

  const [customizing, setCustomizing] = useState(false);
  const [bufferPick, setBufferPick] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reconfirm reads the real tenant column (DB default 45).
  const reconfirm = tenant?.confirmation_window_min ?? 45;

  // Buffer: the uniform buffer across existing services, else the design
  // default (15) until the user picks.
  const uniformBuffer =
    services && services.length > 0 && services.every((s) => s.buffer_min === services[0].buffer_min) ? services[0].buffer_min : null;
  const buffer = bufferPick ?? uniformBuffer ?? 15;

  async function pickReconfirm(value: number) {
    setError(null);
    try {
      await updateTenantSettings(client, { confirmation_window_min: value });
      void queryClient.invalidateQueries({ queryKey: ['tenant'] });
    } catch {
      setError(L.save_rule_error);
    }
  }

  async function pickBuffer(value: number) {
    setBufferPick(value);
    setError(null);
    try {
      await Promise.all((services ?? []).map((service) => updateService(client, service.service_id, { buffer_min: value })));
      void queryClient.invalidateQueries({ queryKey: ['services'] });
    } catch {
      setError(L.save_rule_error);
    }
  }

  return (
    <>
      <View style={{ flex: 1, paddingTop: 20 }}>
        <StepIntro kicker={L.rules_kicker} title={L.rules_title} why={L.rules_why} />

        <View style={{ marginTop: 18, gap: 9 }}>
          <RuleCard
            idPrefix="rule-buffer"
            label={L.rule_buffer}
            help={L.rule_buffer_h}
            value={buffer}
            options={BUFFER_OPTS}
            customizing={customizing}
            onPick={(value) => void pickBuffer(value)}
          />
          <RuleCard
            idPrefix="rule-reconfirm"
            label={L.rule_reconfirm}
            help={L.rule_reconfirm_h}
            value={reconfirm}
            options={RECONFIRM_OPTS}
            customizing={customizing}
            onPick={(value) => void pickReconfirm(value)}
          />
        </View>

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
