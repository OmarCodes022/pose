import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, StyleSheet, Text, TextInput, View } from 'react-native';
import { createBooking } from '../api/bookings';
import { searchCustomers, type CustomerSearchResult } from '../api/customer';
import { fetchServices, type Service } from '../api/services';
import { useApiClient } from '../api/useApiClient';
import type { CalendarStackParamList } from '../navigation/types';

// SPEC.md section 10.4: manual create, the provider is never blocked
// by the AI flow - straight to a confirmed booking, no availability
// or flow-completion gating.
export function NewBookingScreen() {
  const route = useRoute<RouteProp<CalendarStackParamList, 'NewBooking'>>();
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'NewBooking'>>();
  const { initialDate } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const [searchText, setSearchText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSearchResult | null>(null);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [startsAt, setStartsAt] = useState(`${initialDate}T09:00:00+00:00`);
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

  async function handleCreate() {
    if (!selectedCustomer || !selectedService) return;
    setIsSubmitting(true);
    setHasError(false);
    try {
      await createBooking(client, {
        customer_id: selectedCustomer.customer_id,
        service_id: selectedService.service_id,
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

  const canCreate = selectedCustomer !== null && selectedService !== null && !isSubmitting;

  return (
    <View style={styles.container}>
      <Text style={styles.label}>Customer</Text>
      {selectedCustomer ? (
        <View style={styles.selectedRow}>
          <Text style={styles.selectedText}>{selectedCustomer.display_name ?? selectedCustomer.phone_number}</Text>
          <Button title="Change" onPress={() => setSelectedCustomer(null)} />
        </View>
      ) : (
        <>
          <TextInput
            style={styles.input}
            placeholder="Search by name or phone"
            value={searchText}
            onChangeText={setSearchText}
            onSubmitEditing={() => setSearchQuery(searchText)}
          />
          {searchResults?.map((result) => (
            <Button
              key={result.customer_id}
              title={result.display_name ?? result.phone_number}
              onPress={() => setSelectedCustomer(result)}
            />
          ))}
        </>
      )}

      <Text style={styles.label}>Service</Text>
      {selectedService ? (
        <View style={styles.selectedRow}>
          <Text style={styles.selectedText}>{selectedService.name ?? 'Unknown service'}</Text>
          <Button title="Change" onPress={() => setSelectedService(null)} />
        </View>
      ) : (
        services?.map((service) => (
          <Button key={service.service_id} title={service.name ?? 'Unknown service'} onPress={() => setSelectedService(service)} />
        ))
      )}

      <Text style={styles.label}>Starts at</Text>
      <TextInput style={styles.input} value={startsAt} onChangeText={setStartsAt} placeholder="2026-03-06T09:00:00+00:00" />

      {hasError && <Text style={styles.error}>Could not create this booking. Try again.</Text>}
      <Button title="Create booking" onPress={() => void handleCreate()} disabled={!canCreate} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 12,
  },
  label: {
    fontSize: 13,
    color: '#666666',
    marginTop: 8,
  },
  input: {
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  selectedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectedText: {
    fontSize: 16,
    fontWeight: '600',
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
});
