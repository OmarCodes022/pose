import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { ApiClient } from '../../api/client';
import type { ConversationMessage } from '../../api/conversationDetail';
import { requestMediaUploadUrl, uploadMediaFile } from '../../api/media';
import { sendManualImageMessage, sendManualMessage } from '../../api/takeover';
import { FadeSlideIn, PressableScale, PulseDot } from '../anim';
import { MicGlyph } from '../Glyphs';
import { colors, fonts, radius } from '../../theme';
import { AttachSheet, type AttachKind } from './AttachSheet';
import { formatSeconds, messagePreview, quoteMeta, WAVE } from './meta';

// The sticky composer (design: conversation footer): channel pill, the
// reply-preview strip, then + / input / send-or-mic. Recording replaces
// the whole row with cancel + pulsing dot + m:ss + waveform + send.
//
// Transport honesty: text and image sends are real. Voice notes,
// documents and location have no send transport (POST /messages accepts
// only text|image), so those paths record/offer the full UI and then
// surface the gap in an amber notice (app_* keys - honesty copy the
// prototype does not carry) instead of faking a sent bubble.

// The channel pill's label is channel data, not copy: the prototype takes
// it from CH[channel].label and it reads "WhatsApp" in every locale.
const CHANNEL_LABEL = 'WhatsApp';

export function ComposeBar({
  conversationId,
  client,
  onSent,
  bottomInset,
  replyTo,
  onClearReply,
  customerName,
  onBookSession,
}: {
  conversationId: string;
  client: ApiClient;
  onSent: () => void;
  bottomInset: number;
  replyTo: ConversationMessage | null;
  onClearReply: () => void;
  customerName?: string;
  onBookSession?: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'danger' | 'amber' } | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);

  // Voice recording (expo-audio). The 1s timer drives the m:ss readout;
  // both it and the recorder are torn down on unmount.
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(
    () => () => {
      if (recTimer.current) clearInterval(recTimer.current);
    },
    [],
  );

  function stopTimer() {
    if (recTimer.current) clearInterval(recTimer.current);
    recTimer.current = null;
  }

  async function startRecording() {
    setNotice(null);
    const perm = await AudioModule.requestRecordingPermissionsAsync();
    if (!perm.granted) {
      setNotice({ text: t('app_mic_denied'), tone: 'amber' });
      return;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    setRecSec(0);
    setRecording(true);
    recTimer.current = setInterval(() => setRecSec((s) => s + 1), 1000);
  }

  async function endRecording(send: boolean) {
    stopTimer();
    setRecording(false);
    setRecSec(0);
    try {
      await recorder.stop();
    } catch {
      // A recorder that never started has nothing to stop.
    }
    await setAudioModeAsync({ allowsRecording: false });
    // No transport for audio messages yet - surface the gap, never a fake
    // sent bubble (the customer would not have received anything).
    if (send) setNotice({ text: t('app_voice_gap'), tone: 'amber' });
  }

  async function handleSend() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setIsSending(true);
    setNotice(null);
    try {
      // When a reply is staged, quote its message id so WhatsApp threads it.
      await sendManualMessage(client, conversationId, trimmed, replyTo?.message_id);
      setText('');
      onClearReply();
      onSent();
    } catch {
      setNotice({ text: t('app_send_failed'), tone: 'danger' });
    } finally {
      setIsSending(false);
    }
  }

  async function sendPickedImage(result: ImagePicker.ImagePickerResult) {
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset) return;
    setIsSending(true);
    setNotice(null);
    try {
      const contentType = asset.mimeType ?? 'image/jpeg';
      const { media_s3_key, upload_url } = await requestMediaUploadUrl(client, conversationId, contentType);
      await uploadMediaFile(upload_url, asset.uri, contentType);
      await sendManualImageMessage(client, conversationId, media_s3_key, text.trim());
      setText('');
      onSent();
    } catch {
      setNotice({ text: t('app_send_failed'), tone: 'danger' });
    } finally {
      setIsSending(false);
    }
  }

  async function handleAttach(kind: AttachKind) {
    if (kind === 'photo') {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) return;
      await sendPickedImage(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] }));
      return;
    }
    if (kind === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return;
      await sendPickedImage(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] }));
      return;
    }
    // Document / location sends have no backend transport yet.
    setNotice({ text: kind === 'document' ? t('app_doc_gap') : t('app_loc_gap'), tone: 'amber' });
  }

  const canSend = !isSending && text.trim().length > 0;

  return (
    <View
      style={{
        borderTopWidth: 1,
        borderTopColor: colors.line,
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: Math.max(bottomInset, 12),
        gap: 7,
        backgroundColor: colors.s2,
      }}
    >
      {/* Channel pill (design: composeCh). WhatsApp is the only channel. */}
      <View
        style={{
          alignSelf: 'flex-start',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingVertical: 3,
          paddingHorizontal: 9,
          borderRadius: 8,
          backgroundColor: colors.sageDim,
          borderWidth: 1,
          borderColor: colors.line,
        }}
      >
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.sage }} />
        <Text style={{ fontSize: 10.5, fontFamily: fonts.bodyBold, color: colors.sage }}>{CHANNEL_LABEL}</Text>
      </View>
      {notice && (
        <Text style={{ fontSize: 13, color: notice.tone === 'danger' ? colors.danger : colors.amber, fontFamily: fonts.body }}>{notice.text}</Text>
      )}
      {replyTo && !recording && <ReplyPreview message={replyTo} customerName={customerName} onCancel={onClearReply} />}
      {recording ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2, paddingRight: 2, paddingLeft: 4 }}>
          <Pressable
            onPress={() => void endRecording(false)}
            accessibilityLabel={t('app_cancel_recording')}
            style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: colors.danger, fontSize: 15 }}>✕</Text>
          </Pressable>
          <PulseDot size={9} color={colors.danger} duration={1200} />
          <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx, minWidth: 40, fontVariant: ['tabular-nums'] }}>
            {formatSeconds(recSec)}
          </Text>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2, height: 22, overflow: 'hidden', opacity: 0.6 }}>
            {WAVE.map((h, i) => (
              <View key={i} style={{ width: 2.5, height: h, backgroundColor: colors.t2, borderRadius: 2 }} />
            ))}
          </View>
          <PressableScale
            onPress={() => void endRecording(true)}
            accessibilityLabel={t('app_send_voice')}
            style={{ width: 38, height: 38, borderRadius: radius.round, backgroundColor: colors.sage, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 19, fontFamily: fonts.bodyBold, color: colors.bg, marginTop: -2 }}>→</Text>
          </PressableScale>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          <PressableScale
            onPress={() => setAttachOpen(true)}
            disabled={isSending}
            accessibilityLabel={t('app_attach')}
            hitSlop={6}
            style={{
              width: 38,
              height: 38,
              borderRadius: radius.round,
              backgroundColor: colors.s1,
              borderWidth: 1,
              borderColor: colors.line2,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 23, color: colors.t2, marginTop: -2 }}>+</Text>
          </PressableScale>
          <TextInput
            style={{
              flex: 1,
              minHeight: 40,
              maxHeight: 110,
              backgroundColor: colors.field,
              borderWidth: 1,
              borderColor: colors.line2,
              borderRadius: 20,
              paddingHorizontal: 15,
              paddingVertical: 10,
              fontSize: 14,
              color: colors.tx,
              fontFamily: fonts.body,
            }}
            placeholder={t('type_ph')}
            placeholderTextColor={colors.t3}
            value={text}
            onChangeText={setText}
            multiline
          />
          {text.trim().length > 0 ? (
            <PressableScale
              onPress={() => void handleSend()}
              disabled={!canSend}
              accessibilityLabel={t('fwd_send')}
              style={{
                width: 38,
                height: 38,
                borderRadius: radius.round,
                backgroundColor: colors.sage,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: canSend ? 1 : 0.6,
              }}
            >
              <Text style={{ fontSize: 19, fontFamily: fonts.bodyBold, color: colors.bg, marginTop: -2 }}>→</Text>
            </PressableScale>
          ) : (
            <PressableScale
              onPress={() => void startRecording()}
              disabled={isSending}
              accessibilityLabel={t('app_record_voice')}
              style={{
                width: 38,
                height: 38,
                borderRadius: radius.round,
                backgroundColor: colors.sage,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MicGlyph color={colors.bg} />
            </PressableScale>
          )}
        </View>
      )}
      {attachOpen && <AttachSheet onClose={() => setAttachOpen(false)} onPick={(kind) => void handleAttach(kind)} onBook={onBookSession} />}
    </View>
  );
}

// The reply-quote strip above the input (design: replyPreviewOpen): --s1
// with a 3px left border in the quoted author's colour, .18s entrance.
export function ReplyPreview({
  message,
  customerName,
  onCancel,
}: {
  message: ConversationMessage;
  customerName?: string;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const q = quoteMeta(message, customerName);
  return (
    <FadeSlideIn duration={180} style={{ flexDirection: 'row', alignItems: 'stretch', gap: 9 }}>
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 9,
          backgroundColor: colors.s1,
          borderWidth: 1,
          borderColor: colors.line,
          borderLeftWidth: 3,
          borderLeftColor: q.color,
          borderRadius: 11,
          paddingVertical: 7,
          paddingHorizontal: 11,
        }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, color: q.color }}>{q.label}</Text>
          <Text numberOfLines={1} style={{ fontSize: 12.5, color: colors.t2, lineHeight: 16, marginTop: 1, fontFamily: fonts.body }}>
            {messagePreview(message)}
          </Text>
        </View>
        <Pressable onPress={onCancel} accessibilityLabel={t('app_cancel_reply')} hitSlop={8} style={{ width: 26, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: colors.t3, fontSize: 16 }}>✕</Text>
        </Pressable>
      </View>
    </FadeSlideIn>
  );
}
