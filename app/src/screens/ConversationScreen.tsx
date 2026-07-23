import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAudioPlayer } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ApiClient } from '../api/client';
import { fetchConversationDetail, type ConversationDetail, type ConversationMessage } from '../api/conversationDetail';
import { requestMediaUploadUrl, uploadMediaFile } from '../api/media';
import { deleteMessage, editMessage } from '../api/messageActions';
import { resumeConversation, sendManualImageMessage, sendManualMessage, takeoverConversation } from '../api/takeover';
import { useApiClient } from '../api/useApiClient';
import { ApprovalCard } from '../components/ApprovalCard';
import { FlowProgress } from '../components/FlowProgress';
import type { InboxStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// Conversation, ported from the posé prototype (isConversation): a
// sticky header with tinted avatar, the flow chip strip, the AI-status
// bar with takeover/resume, message bubbles tinted by author (customer /
// posé AI / You), the inline draft-approval card, and the composer.
// SPEC.md 10.2. All takeover/send/edit/delete/media logic is preserved.

// Author -> bubble treatment. Customer bubbles sit left on --s1; the
// two "our side" authors sit right, tinted sage (the AI) or clay (you),
// each with a small label above the text.
const BUBBLE: Record<ConversationMessage['author'], { align: 'flex-start' | 'flex-end'; bg: string; border: string; label: string | null; labelColor: string }> = {
  customer: { align: 'flex-start', bg: colors.s1, border: colors.line, label: null, labelColor: colors.t3 },
  agent: { align: 'flex-end', bg: colors.sageDim, border: 'rgba(168,198,160,0.32)', label: 'posé AI', labelColor: colors.sage },
  provider: { align: 'flex-end', bg: colors.clayDim, border: 'rgba(221,165,136,0.32)', label: 'You', labelColor: colors.clay },
};

const AI_STATUS: Record<ConversationDetail['ai_status'], { label: string; accent: string }> = {
  auto: { label: 'AI is replying', accent: colors.sage },
  paused: { label: 'AI paused · awaiting your approval', accent: colors.amber },
  manual: { label: 'You have taken over this conversation', accent: colors.clay },
};

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function ConversationScreen() {
  const route = useRoute<RouteProp<InboxStackParamList, 'Conversation'>>();
  const navigation = useNavigation<NativeStackNavigationProp<InboxStackParamList, 'Conversation'>>();
  const insets = useSafeAreaInsets();
  const { conversationId, customerName } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['conversation', conversationId];
  const { data, isLoading, isError } = useQuery({ queryKey, queryFn: () => fetchConversationDetail(client, conversationId) });
  const customerId = data?.customer_id;

  const header = (
    <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 9, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.s0 }}>
      <Pressable onPress={() => navigation.goBack()} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 27, color: colors.sage, marginTop: -3 }}>‹</Text>
      </Pressable>
      <View style={{ width: 37, height: 37, borderRadius: radius.round, backgroundColor: colors.sageDim, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: fonts.serifSemibold, fontSize: 14, color: colors.sage }}>{initialsFor(customerName)}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 15.5, fontFamily: fonts.bodyBold, color: colors.tx }}>{customerName}</Text>
        <Text style={{ fontSize: 11.5, color: colors.t3, fontFamily: fonts.body }}>WhatsApp</Text>
      </View>
      {customerId && (
        <Pressable onPress={() => navigation.navigate('CustomerSheet', { customerId, customerName })} hitSlop={8} style={{ paddingHorizontal: 6, paddingVertical: 6 }}>
          <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.t2 }}>Customer</Text>
        </Pressable>
      )}
    </View>
  );

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.s0 }}>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.sage} />
        </View>
      </View>
    );
  }

  if (isError || !data) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.s0 }}>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load this conversation.</Text>
        </View>
      </View>
    );
  }

  const invalidate = () => void queryClient.invalidateQueries({ queryKey });

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      {header}
      <FlowProgress steps={data.flow_progress.steps} currentStep={data.flow_progress.current_step} completedSteps={data.flow_progress.completed_steps} />
      <AiStatusBar conversationId={conversationId} aiStatus={data.ai_status} client={client} onChanged={invalidate} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
        {data.messages.map((message) => (
          <MessageBubble key={message.message_id} message={message} conversationId={conversationId} client={client} onChanged={invalidate} />
        ))}
      </ScrollView>
      {data.pending_draft && <ApprovalCard conversationId={conversationId} draft={data.pending_draft} onActionComplete={invalidate} />}
      <ComposeBar conversationId={conversationId} client={client} onSent={invalidate} bottomInset={insets.bottom} />
    </View>
  );
}

function AiStatusBar({ conversationId, aiStatus, client, onChanged }: { conversationId: string; aiStatus: ConversationDetail['ai_status']; client: ApiClient; onChanged: () => void }) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { label, accent } = AI_STATUS[aiStatus];

  async function run(action: () => Promise<unknown>) {
    setIsSubmitting(true);
    try {
      await action();
      onChanged();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: `${accent}14`, borderBottomWidth: 1, borderBottomColor: colors.line }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: accent }} />
      <Text style={{ flex: 1, fontSize: 12.5, color: colors.t2, fontFamily: fonts.bodyMedium }}>{label}</Text>
      {aiStatus === 'auto' ? (
        <StatusButton label="Take over" onPress={() => void run(() => takeoverConversation(client, conversationId))} disabled={isSubmitting} />
      ) : (
        <StatusButton label="Resume AI" onPress={() => void run(() => resumeConversation(client, conversationId))} disabled={isSubmitting} />
      )}
    </View>
  );
}

function StatusButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.s2, borderWidth: 1, borderColor: colors.line2, opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontSize: 12.5, fontFamily: fonts.bodyBold, color: colors.tx }}>{label}</Text>
    </Pressable>
  );
}

function ComposeBar({ conversationId, client, onSent, bottomInset }: { conversationId: string; client: ApiClient; onSent: () => void; bottomInset: number }) {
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

  const canSend = !isSending && text.trim().length > 0;
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.line, paddingHorizontal: 12, paddingTop: 10, paddingBottom: Math.max(bottomInset, 10), gap: 8, backgroundColor: colors.s0 }}>
      {hasError && <Text style={{ fontSize: 13, color: colors.danger, fontFamily: fonts.body }}>Could not send this message. Try again.</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        <Pressable onPress={() => void handleAttachImage()} disabled={isSending} hitSlop={6} style={{ width: 40, height: 40, borderRadius: radius.round, backgroundColor: colors.s2, borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 20, color: colors.t2, marginTop: -2 }}>+</Text>
          <Text style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}>Attach</Text>
        </Pressable>
        <TextInput
          style={{ flex: 1, minHeight: 40, maxHeight: 110, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.xl, paddingHorizontal: 14, paddingVertical: 9, fontSize: 14.5, color: colors.tx, fontFamily: fonts.body }}
          placeholder="Type a message..."
          placeholderTextColor={colors.t3}
          value={text}
          onChangeText={setText}
          multiline
        />
        <Pressable onPress={() => void handleSend()} disabled={!canSend} style={{ height: 40, paddingHorizontal: 16, borderRadius: radius.xl, backgroundColor: canSend ? colors.sage : colors.s2, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: canSend ? colors.bg : colors.t3 }}>Send</Text>
        </Pressable>
      </View>
    </View>
  );
}

function MessageBubble({ message, conversationId, client, onChanged }: { message: ConversationMessage; conversationId: string; client: ApiClient; onChanged: () => void }) {
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(message.content ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const b = BUBBLE[message.author];
  const rightSide = b.align === 'flex-end';
  const bubbleRadius = { borderRadius: 20, [rightSide ? 'borderBottomRightRadius' : 'borderBottomLeftRadius']: 7 } as const;
  // Only a message this side sent, confirmed by WhatsApp (wa_message_id)
  // and not already deleted, can be edited/deleted - matches the API.
  const canModify = message.author !== 'customer' && message.kind === 'text' && !!message.wa_message_id && !message.deleted_at;

  if (message.deleted_at) {
    return (
      <View style={{ alignSelf: b.align, maxWidth: '82%', paddingVertical: 10, paddingHorizontal: 13, borderRadius: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line2 }}>
        <Text style={{ fontSize: 14.5, fontStyle: 'italic', color: colors.t3, fontFamily: fonts.body }}>Message deleted</Text>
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
      <View style={[{ alignSelf: b.align, maxWidth: '82%', backgroundColor: b.bg, borderWidth: 1, borderColor: b.border, paddingVertical: 10, paddingHorizontal: 13 }, bubbleRadius]}>
        <TextInput style={{ minHeight: 40, maxHeight: 110, backgroundColor: colors.field, borderRadius: radius.md, padding: 8, fontSize: 14.5, color: colors.tx, fontFamily: fonts.body }} value={editText} onChangeText={setEditText} multiline />
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6, justifyContent: 'flex-end' }}>
          <BubbleAction label="Cancel" color={colors.t3} onPress={() => { setEditText(message.content ?? ''); setIsEditing(false); }} disabled={isSubmitting} />
          <BubbleAction label="Save" color={colors.sage} onPress={() => void handleSaveEdit()} disabled={isSubmitting || editText.trim().length === 0} />
        </View>
      </View>
    );
  }

  return (
    <View style={[{ alignSelf: b.align, maxWidth: '82%', backgroundColor: b.bg, borderWidth: 1, borderColor: b.border, paddingVertical: 9, paddingHorizontal: 13 }, bubbleRadius]}>
      {b.label && <Text style={{ fontSize: 10.5, fontFamily: fonts.bodyBold, color: b.labelColor, marginBottom: 3 }}>{b.label}</Text>}
      <MessageContent message={message} />
      {canModify && (
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 5, justifyContent: 'flex-end' }}>
          <BubbleAction label="Edit" color={colors.t2} onPress={() => setIsEditing(true)} disabled={isSubmitting} />
          <BubbleAction label="Delete" color={colors.danger} onPress={() => void handleDelete()} disabled={isSubmitting} />
        </View>
      )}
    </View>
  );
}

function BubbleAction({ label, color, onPress, disabled }: { label: string; color: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={{ opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontSize: 12.5, fontFamily: fonts.bodySemibold, color }}>{label}</Text>
    </Pressable>
  );
}

// Inline media (SPEC.md 9.6): images render directly, audio gets a
// play/pause player, documents open in the OS handler. Falls back to a
// label when media_url is not ready.
function MessageContent({ message }: { message: ConversationMessage }) {
  if (message.kind === 'image' && message.media_url) {
    return (
      <View>
        <Image source={{ uri: message.media_url }} style={{ width: 220, height: 220, borderRadius: 12 }} resizeMode="cover" />
        {message.content ? <Text style={{ fontSize: 14.5, color: colors.tx, marginTop: 5, fontFamily: fonts.body }}>{message.content}</Text> : null}
      </View>
    );
  }
  if (message.kind === 'audio' && message.media_url) {
    return <AudioPlayer url={message.media_url} />;
  }
  if (message.kind === 'document' && message.media_url) {
    const mediaUrl = message.media_url;
    return (
      <Pressable onPress={() => void Linking.openURL(mediaUrl)}>
        <Text style={{ fontSize: 14.5, color: colors.sage, fontFamily: fonts.bodySemibold }}>{message.content || 'Open document'}</Text>
      </Pressable>
    );
  }
  const text = message.kind === 'text' ? (message.content ?? '') : `[${message.kind} attachment]`;
  return <Text style={{ fontSize: 14.5, color: colors.tx, fontFamily: fonts.body, lineHeight: 20 }}>{text}</Text>;
}

function AudioPlayer({ url }: { url: string }) {
  const player = useAudioPlayer(url);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <BubbleAction label="Play" color={colors.sage} onPress={() => player.play()} />
      <BubbleAction label="Pause" color={colors.t2} onPress={() => player.pause()} />
      <Text style={{ fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>Voice note</Text>
    </View>
  );
}
