import { useQuery } from '@tanstack/react-query';
import { Text, View } from 'react-native';
import { fetchAvailability } from '../../api/availability';
import { useApiClient } from '../../api/useApiClient';
import { colors, fonts } from '../../theme';
import { useOnboardingCopy, useWeekdayLabels } from './copy';
import { BackSkipRow, CustomizeButton, ListCard, PrimaryButton, StepIntro, StepLoading, StepLoadError } from './shared';

// Step 3 - Availability, read-only. The real weekly rules as one row per
// day: open days show their "09:00 – 18:00" intervals (joined with · when
// a day has several), closed days render in t3. Customize hands off to
// the real Hours screen; back returns to this step.

export function StepAvailability({ onNext, onBack, onSkip, onCustomize }: { onNext: () => void; onBack: () => void; onSkip: () => void; onCustomize: () => void }) {
  const L = useOnboardingCopy();
  const WEEKDAY_LABELS = useWeekdayLabels();
  const client = useApiClient();
  // Same key as the real Hours screen, so edits made there invalidate
  // straight into this step on return.
  const { data, isLoading, isError } = useQuery({
    queryKey: ['availability'],
    queryFn: () => fetchAvailability(client),
  });

  return (
    <>
      <View style={{ flex: 1, paddingTop: 20 }}>
        <StepIntro kicker={L.av_kicker} title={L.av_title} why={L.av_why} />

        {isLoading ? (
          <StepLoading />
        ) : isError || !data ? (
          <StepLoadError text={L.load_hours_error} />
        ) : (
          <ListCard>
            {WEEKDAY_LABELS.map((label, weekday) => {
              const intervals = data.weekly_rules
                .filter((rule) => rule.weekday === weekday)
                .sort((a, b) => a.start_time.localeCompare(b.start_time))
                .map((rule) => `${rule.start_time.slice(0, 5)} – ${rule.end_time.slice(0, 5)}`);
              const off = intervals.length === 0;
              return (
                <View
                  key={label}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingVertical: 11,
                    paddingHorizontal: 14,
                    borderBottomWidth: weekday === WEEKDAY_LABELS.length - 1 ? 0 : 1,
                    borderBottomColor: colors.line,
                  }}
                >
                  <Text style={{ flex: 1, fontFamily: fonts.bodySemibold, fontSize: 13.5, color: off ? colors.t3 : colors.tx }}>{label}</Text>
                  <Text style={{ fontFamily: fonts.body, fontSize: 13, color: off ? colors.t3 : colors.t2, fontVariant: ['tabular-nums'] }}>
                    {off ? L.closed : intervals.join(' · ')}
                  </Text>
                </View>
              );
            })}
          </ListCard>
        )}
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <PrimaryButton flex label={L.looks_good} onPress={onNext} />
        <CustomizeButton onPress={onCustomize} />
      </View>
      <BackSkipRow onBack={onBack} onSkip={onSkip} />
    </>
  );
}
