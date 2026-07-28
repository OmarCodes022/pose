import { useQuery } from '@tanstack/react-query';
import { Text, View } from 'react-native';
import { fetchServices, type Service } from '../../api/services';
import { useApiClient } from '../../api/useApiClient';
import { colors, em, fonts, radius } from '../../theme';
import { useOnboardingCopy } from './copy';
import { BackSkipRow, CustomizeButton, ListCard, PrimaryButton, StepIntro, StepLoading, StepLoadError } from './shared';

// Step 2 - Services, read-only. Real /services data (inactive included):
// active rows get a sage dot, inactive ones dim to .55 with an INACTIVE
// outline tag. The footer note counts ACTIVE services only, flipping to
// the danger variant when none - because with zero active services the AI
// stays off (the blocked-AI gate). Customize hands off to the real
// Services screen; back returns to this step.

// Same meta derivation as the real Services screen ("60 min · 70 €",
// ranges as "130–160 €"). The currency symbol tracks the business, not the
// app language, so it stays literal; the minutes unit is a design string
// (unit_min - "мин" in Russian), so it comes in translated from the caller.
function metaLabel(service: Service, unitMin: string): string {
  if (service.price_min === null) return `${service.duration_min} ${unitMin}`;
  const price =
    service.price_max !== null && service.price_max !== service.price_min
      ? `${service.price_min}–${service.price_max} €`
      : `${service.price_min} €`;
  return `${service.duration_min} ${unitMin} · ${price}`;
}

export function StepServices({ onNext, onBack, onSkip, onCustomize }: { onNext: () => void; onBack: () => void; onSkip: () => void; onCustomize: () => void }) {
  const L = useOnboardingCopy();
  const client = useApiClient();
  // Same key as the real Services screen, so edits made there (via
  // Customize) invalidate straight into this step on return.
  const { data, isLoading, isError } = useQuery({
    queryKey: ['services', 'all'],
    queryFn: () => fetchServices(client, true),
  });

  const services = data ?? [];
  const activeCount = services.filter((service) => service.active).length;
  const none = activeCount === 0;

  return (
    <>
      <View style={{ flex: 1, paddingTop: 20 }}>
        <StepIntro kicker={L.svc_kicker} title={L.svc_title} why={L.svc_why} />

        {isLoading ? (
          <StepLoading />
        ) : isError ? (
          <StepLoadError text={L.load_services_error} />
        ) : (
          <>
            {services.length > 0 && (
              <ListCard>
                {services.map((service, index) => (
                  <View
                    key={service.service_id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 11,
                      paddingVertical: 12,
                      paddingHorizontal: 14,
                      borderBottomWidth: index === services.length - 1 ? 0 : 1,
                      borderBottomColor: colors.line,
                      opacity: service.active ? 1 : 0.55,
                    }}
                  >
                    <View style={{ width: 7, height: 7, borderRadius: radius.round, backgroundColor: service.active ? colors.sage : colors.line2 }} />
                    <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.tx }}>
                      {service.name ?? L.untitled_service}
                    </Text>
                    <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.t2 }}>{metaLabel(service, L.unit_min)}</Text>
                    {!service.active && (
                      <Text
                        style={{
                          fontFamily: fonts.bodyBold,
                          fontSize: 9.5,
                          letterSpacing: em(9.5, 0.04),
                          textTransform: 'uppercase',
                          color: colors.t3,
                          borderWidth: 1,
                          borderColor: colors.line2,
                          paddingVertical: 2,
                          paddingHorizontal: 6,
                          borderRadius: 6,
                          overflow: 'hidden',
                        }}
                      >
                        {L.svc_inactive}
                      </Text>
                    )}
                  </View>
                ))}
              </ListCard>
            )}

            <View
              style={{
                marginTop: 14,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 9,
                paddingVertical: 11,
                paddingHorizontal: 13,
                borderRadius: radius.input,
                backgroundColor: none ? colors.dangerDim : colors.sageDim,
                borderWidth: 1,
                borderColor: none ? 'rgba(229,143,130,0.3)' : 'rgba(168,198,160,0.3)',
              }}
            >
              <View style={{ width: 7, height: 7, borderRadius: radius.round, backgroundColor: none ? colors.danger : colors.sage }} />
              <Text style={{ flex: 1, fontFamily: fonts.bodySemibold, fontSize: 12, color: none ? colors.danger : colors.sage, lineHeight: 12 * 1.4 }}>
                {none ? L.svc_none : L.svc_ok.replace('{n}', String(activeCount))}
              </Text>
            </View>
          </>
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
