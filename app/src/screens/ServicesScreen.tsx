import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, Button, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { fetchServices, type Service } from '../api/services';
import { useApiClient } from '../api/useApiClient';
import type { SettingsStackParamList } from '../navigation/types';

// SPEC.md section 10.5: services CRUD with per-language labels,
// prices, durations, buffers, AI notes. Inactive services are shown
// too (deactivating is the "delete" - a provider needs to see and be
// able to reactivate one).
export function ServicesScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SettingsStackParamList, 'Services'>>();
  const client = useApiClient();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['services', 'all'],
    queryFn: () => fetchServices(client, true),
  });

  return (
    <View style={styles.container}>
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      ) : isError ? (
        <View style={styles.center}>
          <Text>Could not load services.</Text>
        </View>
      ) : (
        <FlatList
          data={data}
          keyExtractor={(item) => item.service_id}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text>No services yet.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <ServiceRow item={item} onPress={() => navigation.navigate('ServiceEdit', { serviceId: item.service_id })} />
          )}
        />
      )}
      <View style={styles.addRow}>
        <Button title="Add service" onPress={() => navigation.navigate('ServiceEdit', undefined)} />
      </View>
    </View>
  );
}

function ServiceRow({ item, onPress }: { item: Service; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} testID={`service-${item.service_id}`} style={styles.row}>
      <View style={styles.rowContent}>
        <Text style={styles.name}>{item.name ?? 'Untitled service'}</Text>
        <Text style={styles.meta}>
          {item.duration_min} min{item.price_min !== null ? ` - ${item.price_min}` : ''}
          {item.price_max !== null && item.price_max !== item.price_min ? `-${item.price_max}` : ''}
        </Text>
      </View>
      {!item.active && <Text style={styles.inactiveLabel}>inactive</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  rowContent: {
    flex: 1,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
  },
  meta: {
    fontSize: 14,
    color: '#666666',
  },
  inactiveLabel: {
    fontSize: 12,
    color: '#FF3B30',
  },
  addRow: {
    padding: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e0e0e0',
  },
});
