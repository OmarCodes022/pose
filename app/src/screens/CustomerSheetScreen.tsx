import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useState } from 'react';
import { ActivityIndicator, Button, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import type { ApiClient } from '../api/client';
import { fetchCustomerDetail, updateCustomer, type CustomerDetail } from '../api/customer';
import { useApiClient } from '../api/useApiClient';
import { BookingHistoryList } from '../components/BookingHistoryList';
import type { InboxStackParamList } from '../navigation/types';

// SPEC.md section 10.3: name/phone/tags/notes, the block and VIP note
// overrides, and booking history (stats + past appointments).
export function CustomerSheetScreen() {
  const route = useRoute<RouteProp<InboxStackParamList, 'CustomerSheet'>>();
  const navigation = useNavigation<NativeStackNavigationProp<InboxStackParamList, 'CustomerSheet'>>();
  const { customerId, customerName } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['customer', customerId];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchCustomerDetail(client, customerId),
  });

  useLayoutEffect(() => {
    navigation.setOptions({ title: data?.display_name ?? customerName });
  }, [navigation, customerName, data?.display_name]);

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
        <Text>Could not load this customer.</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <CustomerForm
        customerId={customerId}
        customer={data}
        client={client}
        onSaved={() => void queryClient.invalidateQueries({ queryKey })}
      />
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Booking history</Text>
        <BookingHistoryList bookings={data.bookings} />
      </View>
    </ScrollView>
  );
}

function CustomerForm({
  customerId,
  customer,
  client,
  onSaved,
}: {
  customerId: string;
  customer: CustomerDetail;
  client: ApiClient;
  onSaved: () => void;
}) {
  const [displayName, setDisplayName] = useState(customer.display_name ?? '');
  const [tagsText, setTagsText] = useState(customer.tags.join(', '));
  const [notes, setNotes] = useState(customer.notes ?? '');
  const [vipNote, setVipNote] = useState(customer.vip_note ?? '');
  const [blocked, setBlocked] = useState(customer.blocked);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);

  async function handleSave() {
    setIsSubmitting(true);
    setHasError(false);
    try {
      await updateCustomer(client, customerId, {
        display_name: displayName.trim(),
        tags: tagsText
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        notes: notes.trim(),
        vip_note: vipNote.trim() || null,
        blocked,
      });
      onSaved();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={styles.form}>
      <Text style={styles.label}>Phone</Text>
      <Text style={styles.readOnlyValue}>{customer.phone_number}</Text>

      <Text style={styles.label}>Name</Text>
      <TextInput style={styles.input} value={displayName} onChangeText={setDisplayName} placeholder="Customer name" />

      <Text style={styles.label}>Tags (comma-separated)</Text>
      <TextInput style={styles.input} value={tagsText} onChangeText={setTagsText} placeholder="vip, regular" />

      <Text style={styles.label}>Notes</Text>
      <TextInput style={styles.textArea} multiline value={notes} onChangeText={setNotes} placeholder="Freeform notes" />

      <Text style={styles.label}>VIP note</Text>
      <TextInput
        style={styles.input}
        value={vipNote}
        onChangeText={setVipNote}
        placeholder="Injected into the AI context"
      />

      <View style={styles.switchRow}>
        <Text style={styles.label}>Block (AI never books this customer again)</Text>
        <Switch value={blocked} onValueChange={setBlocked} />
      </View>

      <View style={styles.statsRow}>
        <StatBlock label="No-shows" value={customer.no_show_count} />
        <StatBlock label="Expired" value={customer.expired_count} />
        <StatBlock label="Visits" value={customer.visit_count} />
      </View>

      {hasError && <Text style={styles.error}>Could not save changes. Try again.</Text>}
      <Button title="Save changes" onPress={() => void handleSave()} disabled={isSubmitting} />
    </View>
  );
}

function StatBlock({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.statBlock}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 24,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  form: {
    gap: 12,
  },
  label: {
    fontSize: 13,
    color: '#666666',
  },
  readOnlyValue: {
    fontSize: 15,
  },
  input: {
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  textArea: {
    minHeight: 80,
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
    gap: 8,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e0e0e0',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  statBlock: {
    alignItems: 'center',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '700',
  },
  statLabel: {
    fontSize: 12,
    color: '#666666',
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
});
