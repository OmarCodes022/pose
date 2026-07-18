import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fetchConversationDetail, type ConversationMessage } from '../api/conversationDetail';
import { useApiClient } from '../api/useApiClient';
import { ApprovalCard } from '../components/ApprovalCard';
import type { InboxStackParamList } from '../navigation/types';

// SPEC.md section 10.2: full history with clear, visually distinct
// authorship, the approval card rendered inline when there is one to
// review. Takeover and manual message composition are a separate,
// later pass - this screen is read-and-approve only for now.
const BUBBLE_STYLE: Record<ConversationMessage['author'], { align: 'flex-start' | 'flex-end'; background: string; textColor: string }> = {
  customer: { align: 'flex-start', background: '#e5e5ea', textColor: '#000000' },
  agent: { align: 'flex-end', background: '#0a84ff', textColor: '#ffffff' },
  provider: { align: 'flex-end', background: '#34c759', textColor: '#ffffff' },
};

export function ConversationScreen() {
  const route = useRoute<RouteProp<InboxStackParamList, 'Conversation'>>();
  const navigation = useNavigation<NativeStackNavigationProp<InboxStackParamList, 'Conversation'>>();
  const { conversationId, customerName } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  useLayoutEffect(() => {
    navigation.setOptions({ title: customerName });
  }, [navigation, customerName]);

  const queryKey = ['conversation', conversationId];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchConversationDetail(client, conversationId),
  });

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
        <Text>Could not load this conversation.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.messages}>
        {data.messages.map((message) => (
          <MessageBubble key={message.message_id} message={message} />
        ))}
      </ScrollView>
      {data.pending_draft && (
        <ApprovalCard
          conversationId={conversationId}
          draft={data.pending_draft}
          onActionComplete={() => void queryClient.invalidateQueries({ queryKey })}
        />
      )}
    </View>
  );
}

function MessageBubble({ message }: { message: ConversationMessage }) {
  const bubbleStyle = BUBBLE_STYLE[message.author];
  const text = message.kind === 'text' ? (message.content ?? '') : `[${message.kind} attachment]`;
  return (
    <View style={[styles.bubble, { alignSelf: bubbleStyle.align, backgroundColor: bubbleStyle.background }]}>
      <Text style={[styles.bubbleText, { color: bubbleStyle.textColor }]}>{text}</Text>
    </View>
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
  messages: {
    padding: 16,
    gap: 8,
  },
  bubble: {
    maxWidth: '80%',
    borderRadius: 12,
    padding: 10,
  },
  bubbleText: {
    fontSize: 15,
  },
});
