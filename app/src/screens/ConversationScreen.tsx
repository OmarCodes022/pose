import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAudioPlayer } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { useLayoutEffect, useState } from 'react';
import { ActivityIndicator, Button, Image, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ApiClient } from '../api/client';
import { fetchConversationDetail, type ConversationDetail, type ConversationMessage } from '../api/conversationDetail';
import { requestMediaUploadUrl, uploadMediaFile } from '../api/media';
import { deleteMessage, editMessage } from '../api/messageActions';
import { resumeConversation, sendManualImageMessage, sendManualMessage, takeoverConversation } from '../api/takeover';
import { useApiClient } from '../api/useApiClient';
import { ApprovalCard } from '../components/ApprovalCard';
import { FlowProgress } from '../components/FlowProgress';
import type { InboxStackParamList } from '../navigation/types';

// SPEC.md section 10.2: full history with clear, visually distinct
// authorship, the flow progress indicator, takeover (AI status
// banner + resume), manual message composition, and the approval
// card rendered inline when there is one to review.
const BUBBLE_STYLE: Record<ConversationMessage['author'], { align: 'flex-start' | 'flex-end'; background: string; textColor: string }> = {
  customer: { align: 'flex-start', background: '#e5e5ea', textColor: '#000000' },
  agent: { align: 'flex-end', background: '#0a84ff', textColor: '#ffffff' },
  provider: { align: 'flex-end', background: '#34c759', textColor: '#ffffff' },
};

const AI_STATUS_LABEL: Record<ConversationDetail['ai_status'], string> = {
  auto: 'AI is replying',
  paused: 'AI paused - awaiting your approval',
  manual: 'You have taken over this conversation',
};

export function ConversationScreen() {
  const route = useRoute<RouteProp<InboxStackParamList, 'Conversation'>>();
  const navigation = useNavigation<NativeStackNavigationProp<InboxStackParamList, 'Conversation'>>();
  const { conversationId, customerName } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['conversation', conversationId];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchConversationDetail(client, conversationId),
  });

  const customerId = data?.customer_id;
  useLayoutEffect(() => {
    navigation.setOptions({
      title: customerName,
      headerRight: customerId
        ? () => (
            <Button
              title="Customer"
              onPress={() => navigation.navigate('CustomerSheet', { customerId, customerName })}
            />
          )
        : undefined,
    });
  }, [navigation, customerName, customerId]);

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

  const invalidate = () => void queryClient.invalidateQueries({ queryKey });

  return (
    <View style={styles.container}>
      <FlowProgress
        steps={data.flow_progress.steps}
        currentStep={data.flow_progress.current_step}
        completedSteps={data.flow_progress.completed_steps}
      />
      <AiStatusBar conversationId={conversationId} aiStatus={data.ai_status} client={client} onChanged={invalidate} />
      <ScrollView contentContainerStyle={styles.messages}>
        {data.messages.map((message) => (
          <MessageBubble
            key={message.message_id}
            message={message}
            conversationId={conversationId}
            client={client}
            onChanged={invalidate}
          />
        ))}
      </ScrollView>
      {data.pending_draft && (
        <ApprovalCard conversationId={conversationId} draft={data.pending_draft} onActionComplete={invalidate} />
      )}
      <ComposeBar conversationId={conversationId} client={client} onSent={invalidate} />
    </View>
  );
}

function AiStatusBar({
  conversationId,
  aiStatus,
  client,
  onChanged,
}: {
  conversationId: string;
  aiStatus: ConversationDetail['ai_status'];
  client: ApiClient;
  onChanged: () => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleTakeover() {
    setIsSubmitting(true);
    try {
      await takeoverConversation(client, conversationId);
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResume() {
    setIsSubmitting(true);
    try {
      await resumeConversation(client, conversationId);
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={styles.statusBar}>
      <Text style={styles.statusLabel}>{AI_STATUS_LABEL[aiStatus]}</Text>
      {aiStatus === 'auto' ? (
        <Button title="Take over" onPress={() => void handleTakeover()} disabled={isSubmitting} />
      ) : (
        <Button title="Resume AI" onPress={() => void handleResume()} disabled={isSubmitting} />
      )}
    </View>
  );
}

function ComposeBar({ conversationId, client, onSent }: { conversationId: string; client: ApiClient; onSent: () => void }) {
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [hasError, setHasError] = useState(false);

  async function handleSend() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setIsSending(true);
    setHasError(false);
    try {
      await sendManualMessage(client, conversationId, trimmed);
      setText('');
      onSent();
    } catch {
      setHasError(true);
    } finally {
      setIsSending(false);
    }
  }

  async function handleAttachImage() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset) return;

    setIsSending(true);
    setHasError(false);
    try {
      const contentType = asset.mimeType ?? 'image/jpeg';
      const { media_s3_key, upload_url } = await requestMediaUploadUrl(client, conversationId, contentType);
      await uploadMediaFile(upload_url, asset.uri, contentType);
      await sendManualImageMessage(client, conversationId, media_s3_key, text.trim());
      setText('');
      onSent();
    } catch {
      setHasError(true);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <View style={styles.composeBar}>
      {hasError && <Text style={styles.error}>Could not send this message. Try again.</Text>}
      <View style={styles.composeRow}>
        <Button title="Attach" onPress={() => void handleAttachImage()} disabled={isSending} />
        <TextInput
          style={styles.composeInput}
          placeholder="Type a message..."
          value={text}
          onChangeText={setText}
          multiline
        />
        <Button title="Send" onPress={() => void handleSend()} disabled={isSending || text.trim().length === 0} />
      </View>
    </View>
  );
}

function MessageBubble({
  message,
  conversationId,
  client,
  onChanged,
}: {
  message: ConversationMessage;
  conversationId: string;
  client: ApiClient;
  onChanged: () => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(message.content ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const bubbleStyle = BUBBLE_STYLE[message.author];
  // Only a message this side already sent, that WhatsApp has confirmed
  // (wa_message_id present) and is not already deleted, can be edited
  // or deleted - matches services/api's message_edit_routes.py checks.
  const canModify = message.author !== 'customer' && message.kind === 'text' && !!message.wa_message_id && !message.deleted_at;

  if (message.deleted_at) {
    return (
      <View style={[styles.bubble, { alignSelf: bubbleStyle.align, backgroundColor: bubbleStyle.background }]}>
        <Text style={[styles.bubbleText, styles.deletedText, { color: bubbleStyle.textColor }]}>Message deleted</Text>
      </View>
    );
  }

  async function handleSaveEdit() {
    const trimmed = editText.trim();
    if (!trimmed) return;
    setIsSubmitting(true);
    try {
      await editMessage(client, conversationId, message.message_id, trimmed);
      setIsEditing(false);
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete() {
    setIsSubmitting(true);
    try {
      await deleteMessage(client, conversationId, message.message_id);
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isEditing) {
    return (
      <View style={[styles.bubble, { alignSelf: bubbleStyle.align, backgroundColor: bubbleStyle.background }]}>
        <TextInput style={styles.editInput} value={editText} onChangeText={setEditText} multiline />
        <View style={styles.bubbleActions}>
          <Button title="Save" onPress={() => void handleSaveEdit()} disabled={isSubmitting || editText.trim().length === 0} />
          <Button
            title="Cancel"
            onPress={() => {
              setEditText(message.content ?? '');
              setIsEditing(false);
            }}
            disabled={isSubmitting}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.bubble, { alignSelf: bubbleStyle.align, backgroundColor: bubbleStyle.background }]}>
      <MessageContent message={message} textColor={bubbleStyle.textColor} />
      {canModify && (
        <View style={styles.bubbleActions}>
          <Button title="Edit" onPress={() => setIsEditing(true)} disabled={isSubmitting} />
          <Button title="Delete" onPress={() => void handleDelete()} disabled={isSubmitting} />
        </View>
      )}
    </View>
  );
}

// Inline rendering for the three media kinds WhatsApp carries (SPEC.md
// section 9.6): images render directly, audio gets a real play/pause
// player, documents open in the OS default handler. Falls back to the
// old attachment label when media_url is not there yet (still
// downloading server-side, or the download failed) rather than
// showing a broken image/player.
function MessageContent({ message, textColor }: { message: ConversationMessage; textColor: string }) {
  if (message.kind === 'image' && message.media_url) {
    return (
      <View>
        <Image source={{ uri: message.media_url }} style={styles.mediaImage} resizeMode="cover" />
        {message.content ? <Text style={[styles.bubbleText, styles.mediaCaption, { color: textColor }]}>{message.content}</Text> : null}
      </View>
    );
  }
  if (message.kind === 'audio' && message.media_url) {
    return <AudioPlayer url={message.media_url} textColor={textColor} />;
  }
  if (message.kind === 'document' && message.media_url) {
    const mediaUrl = message.media_url;
    return <Button title={message.content || 'Open document'} onPress={() => void Linking.openURL(mediaUrl)} />;
  }
  const text = message.kind === 'text' ? (message.content ?? '') : `[${message.kind} attachment]`;
  return <Text style={[styles.bubbleText, { color: textColor }]}>{text}</Text>;
}

function AudioPlayer({ url, textColor }: { url: string; textColor: string }) {
  const player = useAudioPlayer(url);
  return (
    <View style={styles.audioRow}>
      <Button title="Play" onPress={() => player.play()} />
      <Button title="Pause" onPress={() => player.pause()} />
      <Text style={[styles.bubbleText, { color: textColor }]}>Voice note</Text>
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
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  statusLabel: {
    fontSize: 13,
    color: '#666666',
    flex: 1,
  },
  composeBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e0e0e0',
    padding: 12,
    gap: 8,
  },
  composeRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  composeInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 100,
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
  bubbleText: {
    fontSize: 15,
  },
  deletedText: {
    fontStyle: 'italic',
  },
  bubbleActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  editInput: {
    minHeight: 40,
    maxHeight: 100,
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
    backgroundColor: '#ffffff',
  },
  mediaImage: {
    width: 220,
    height: 220,
    borderRadius: 8,
  },
  mediaCaption: {
    marginTop: 4,
  },
  audioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
