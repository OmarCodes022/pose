import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, TextInput, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createBooking } from '../api/bookings';
import { searchCustomers, type CustomerSearchResult } from '../api/customer';
import { fetchServices, type Service } from '../api/services';
import { useApiClient } from '../api/useApiClient';
import { PressableScale, ScrIn } from '../components/anim';
import '../i18n';
import type { CalendarStackParamList } from '../navigation/types';
import { colors, em, fonts } from '../theme';

// posé new-booking screen (screens/newBooking.html), ported 1:1: a back
// header, Service and Customer fields, a Date/Time row, the "manual
// bookings skip the AI flow" note, and a sage Create button. All data is
// the real API (customer search, services, createBooking); the provider
// is never blocked by the AI flow - this goes straight to a confirmed
// booking. Copy comes from the i18n resources (design nb_* keys plus
// app_* additions).

function dateLabelOf(startsAt: string, dateFmt: Intl.DateTimeFormat): string {
  const key = startsAt.slice(0, 10);
  return dateFmt.format(new Date(`${key}T00:00:00Z`));
}

function timeLabelOf(startsAt: string): string {
  // startsAt is `${date}T HH:MM:SS+00:00`; show HH:MM verbatim.
  return startsAt.slice(11, 16);
}

// Design shows the service as "name · 60 min" (screens/newBooking.html);
// duration_min is on the Service so we render it, falling back to the
// name alone when it is missing.
function serviceLabelOf(service: Service, t: TFunction): string {
  const name = service.name ?? t('app_unknown_service');
  return service.duration_min ? `${name} · ${service.duration_min} min` : name;
}

export function NewBookingScreen() {
  const { t, i18n } = useTranslation();
  const route = useRoute<RouteProp<CalendarStackParamList, 'NewBooking'>>();
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'NewBooking'>>();
  const { initialDate } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  // The date field follows the app language, not the device locale.
  const lang = i18n.language;
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(lang, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }), [lang]);

  const [searchText, setSearchText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSearchResult | null>(null);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [servicePickerOpen, setServicePickerOpen] = useState(false);
  const [startsAt] = useState(`${initialDate}T09:00:00+00:00`);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);

  const { data: searchResults } = useQuery({
    queryKey: ['customerSearch', searchQuery],
    queryFn: () => searchCustomers(client, searchQuery),
    enabled: searchQuery.trim().length > 0,
  });

  const { data: services } = useQuery({
    queryKey: ['services'],
    queryFn: () => fetchServices(client),
  });

  // Design shows a service pre-filled ("Massage suédois · 60 min"); fall
  // back to the first service until the user picks another, so the default
  // screen matches without storing derived state.
  const activeService = selectedService ?? services?.[0] ?? null;

  async function handleCreate() {
    if (!selectedCustomer || !activeService) return;
    setIsSubmitting(true);
    setHasError(false);
    try {
      await createBooking(client, {
        customer_id: selectedCustomer.customer_id,
        service_id: activeService.service_id,
        starts_at: startsAt,
      });
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      navigation.goBack();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  const canCreate = selectedCustomer !== null && activeService !== null && !isSubmitting;

  return (
    <ScrIn style={{ flex: 1, backgroundColor: colors.s0 }}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <PressableScale onPress={() => navigation.goBack()} scaleTo={0.9} style={styles.backBtn}>
          <Text style={styles.backGlyph}>{Platform.OS === 'android' ? '←' : '‹'}</Text>
        </PressableScale>
        <Text style={styles.headerTitle}>{t('new_booking')}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {/* Service - a single picker field (design) that expands to the
            list of services on tap. */}
        <View>
          <Text style={styles.fieldLabel}>{t('nb_service')}</Text>
          <PressableScale onPress={() => setServicePickerOpen((open) => !open)} scaleTo={0.99} style={styles.field}>
            <Text style={styles.fieldValue}>{activeService ? serviceLabelOf(activeService, t) : t('app_select_service')}</Text>
            <Text style={styles.chevron}>{servicePickerOpen ? '⌄' : '›'}</Text>
          </PressableScale>
          {servicePickerOpen && (
            <View style={styles.pickerList}>
              {services?.map((service) => {
                const isActive = service.service_id === activeService?.service_id;
                return (
                  <PressableScale
                    key={service.service_id}
                    onPress={() => {
                      setSelectedService(service);
                      setServicePickerOpen(false);
                    }}
                    scaleTo={0.99}
                    style={styles.pickerRow}
                  >
                    <Text style={styles.fieldValue}>{serviceLabelOf(service, t)}</Text>
                    {isActive && <Text style={styles.pickerCheck}>✓</Text>}
                  </PressableScale>
                );
              })}
            </View>
          )}
        </View>

        {/* Customer */}
        <View>
          <Text style={styles.fieldLabel}>{t('nb_customer')}</Text>
          {selectedCustomer ? (
            <PressableScale onPress={() => setSelectedCustomer(null)} scaleTo={0.99} style={styles.field}>
              <Text style={styles.fieldValue}>{selectedCustomer.display_name ?? selectedCustomer.phone_number}</Text>
              <Text style={styles.changeText}>{t('app_change')}</Text>
            </PressableScale>
          ) : (
            <View style={{ gap: 8 }}>
              <TextInput
                style={styles.input}
                placeholder={t('app_search_customer_ph')}
                placeholderTextColor={colors.t3}
                value={searchText}
                onChangeText={setSearchText}
                onSubmitEditing={() => setSearchQuery(searchText)}
              />
              {searchResults?.map((result) => (
                <PressableScale key={result.customer_id} onPress={() => setSelectedCustomer(result)} scaleTo={0.99} style={styles.field}>
                  <Text style={styles.fieldValue}>{result.display_name ?? result.phone_number}</Text>
                  <Text style={styles.chevron}>›</Text>
                </PressableScale>
              ))}
            </View>
          )}
        </View>

        {/* Date + Time */}
        <View style={styles.dateTimeRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>{t('nb_date')}</Text>
            <View style={styles.field}>
              <Text style={styles.fieldValue}>{dateLabelOf(startsAt, dateFmt)}</Text>
            </View>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>{t('nb_time')}</Text>
            <View style={styles.field}>
              <Text style={styles.fieldValue}>{timeLabelOf(startsAt)}</Text>
            </View>
          </View>
        </View>

        {/* Note */}
        <View style={styles.note}>
          <View style={styles.noteDot} />
          <Text style={styles.noteText}>{t('nb_note')}</Text>
        </View>

        {hasError && <Text style={styles.error}>{t('app_err_create_booking')}</Text>}

        <PressableScale onPress={() => void handleCreate()} disabled={!canCreate} restOpacity={canCreate ? 1 : 0.5} style={styles.createBtn}>
          <Text style={styles.createText}>{t('nb_create')}</Text>
        </PressableScale>
      </ScrollView>
    </ScrIn>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    backgroundColor: colors.s0,
  },
  backBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 3, // design back button: padding-bottom 3
  },
  backGlyph: {
    fontSize: 27,
    lineHeight: 30,
    color: colors.sage,
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: fonts.bodyBold,
    color: colors.tx,
  },
  body: {
    paddingHorizontal: 18,
    paddingTop: 16,
    gap: 14,
    paddingBottom: 32,
  },
  fieldLabel: {
    fontSize: 11,
    fontFamily: fonts.bodyBold,
    letterSpacing: em(11, 0.05),
    textTransform: 'uppercase',
    color: colors.t3,
    marginBottom: 6,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  fieldValue: {
    fontSize: 14.5,
    fontFamily: fonts.body,
    color: colors.tx,
  },
  chevron: {
    fontSize: 18,
    color: colors.t3,
  },
  pickerList: {
    marginTop: 8,
    gap: 8,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.s1,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  pickerCheck: {
    fontSize: 14,
    color: colors.sage,
  },
  changeText: {
    fontSize: 13.5,
    fontFamily: fonts.bodySemibold,
    color: colors.sage,
  },
  input: {
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
    fontSize: 14.5,
    fontFamily: fonts.body,
    color: colors.tx,
  },
  dateTimeRow: {
    flexDirection: 'row',
    gap: 11,
  },
  note: {
    flexDirection: 'row',
    gap: 9,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.blueDim,
    borderWidth: 1,
    borderColor: 'rgba(157,180,208,0.22)',
  },
  noteDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.blue,
    marginTop: 4,
  },
  noteText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.body,
    color: colors.t2,
    lineHeight: 18.125, // design line-height 1.45 on 12.5px
  },
  error: {
    fontSize: 14,
    fontFamily: fonts.body,
    color: colors.danger,
  },
  createBtn: {
    paddingVertical: 14,
    borderRadius: 13,
    backgroundColor: colors.sage,
    alignItems: 'center',
    marginTop: 2,
  },
  createText: {
    fontSize: 14.5,
    fontFamily: fonts.bodyBold,
    color: colors.bg,
  },
});
