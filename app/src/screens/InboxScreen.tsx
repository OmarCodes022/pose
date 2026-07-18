import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { fetchConversations, type AiStatus, type ConversationSummary } from '../api/conversations';
import { useApiClient } from '../api/useApiClient';
import type { InboxStackParamList } from '../navigation/types';

// SPEC.md section 10.1: all conversations, sorted by last activity,
// unread badges, per-conversation AI status chip.
const AI_STATUS_ICON: Record<AiStatus, string> = {
  auto: '🤖',
  paused: '⏸️',
  manual: '👤',
};

export function InboxScreen() {
  const client = useApiClient();
  const navigation = useNavigation<NativeStackNavigationProp<InboxStackParamList, 'InboxList'>>();
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => fetchConversations(client),
  });

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (isError) {
    return (
      <View style={styles.center}>
        <Text>Could not load conversations.</Text>
      </View>
    );
  }

  return (
    <FlatList
      data={data}
      keyExtractor={(item) => item.conversation_id}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
      ListEmptyComponent={
        <View style={styles.center}>
          <Text>No conversations yet.</Text>
        </View>
      }
      renderItem={({ item }) => (
        <ConversationRow
          item={item}
          onPress={() =>
            navigation.navigate('Conversation', {
              conversationId: item.conversation_id,
              customerName: item.customer_name ?? 'Unknown',
            })
          }
        />
      )}
    />
  );
}

function ConversationRow({ item, onPress }: { item: ConversationSummary; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} testID={`conversation-${item.conversation_id}`} style={styles.row}>
      <Text style={styles.statusIcon}>{AI_STATUS_ICON[item.ai_status]}</Text>
      <View style={styles.rowContent}>
        <View style={styles.rowHeader}>
          <Text style={styles.customerName}>{item.customer_name ?? 'Unknown'}</Text>
          {item.unread_count > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{item.unread_count}</Text>
            </View>
          )}
        </View>
        {item.last_message_preview && (
          <Text style={styles.preview} numberOfLines={1}>
            {item.last_message_preview}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  statusIcon: {
    fontSize: 20,
    marginRight: 12,
  },
  rowContent: {
    flex: 1,
  },
  rowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  customerName: {
    fontSize: 16,
    fontWeight: '600',
  },
  preview: {
    fontSize: 14,
    color: '#666666',
    marginTop: 2,
  },
  badge: {
    backgroundColor: '#FF3B30',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
});
