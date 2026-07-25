import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { ApiClient } from '../api/client';
import type { ConversationMessage } from '../api/conversationDetail';
import { deleteMessage, editMessage } from '../api/messageActions';
import { PressableScale, SheetUp } from './anim';
import { colors, fonts } from '../theme';

// The message-actions bottom sheet (design: conversation-02 msgMenu). Long
// -pressing a bubble opens it. Chrome ported 1:1 from the prototype: a
// reaction row, a Reply/Forward/Copy row, then Edit / Delete / Cancel.
//
// Backend reality (BACKEND_GAP_LEDGER): Edit + Delete are backed by the
// outbound edit/delete envelopes; Copy is clipboard-only. The reaction row
// and Reply/Forward are Track B (backend-gated) - they render to match the
// design but are marked TODO no-ops until the reaction/quote paths exist.
// See design/DESIGN_TODO3_conversation.md.
const L = {
  reply: 'Reply',
  forward: 'Forward',
  copy: 'Copy',
  edit: 'Edit',
  delete: 'Delete',
  cancel: 'Cancel',
  edit_title: 'Edit message',
  save: 'Save',
} as const;

// TODO(track-b): reaction send path (message_reactions / sendReaction) does
// not exist yet - render the row to match the design, wire pick() later.
const REACTIONS = ['❤️', '👍', '😊', '🙏', '✅', '😮'] as const;

function Backdrop({ onPress }: { onPress: () => void }) {
  return <Pressable onPress={onPress} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,5,5,0.55)' }} />;
}

function Grabber() {
  return <View style={{ width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line2, alignSelf: 'center', marginTop: 4, marginBottom: 8 }} />;
}

// Reply / Forward glyphs: a rounded corner with a small triangle head,
// mirrored per direction (design draws these in CSS).
function ReplyIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 17, height: 11 }}>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 17, height: 11, borderColor: color, borderWidth: 2, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 4 }} />
      <View style={{ position: 'absolute', left: -1, top: -1, width: 0, height: 0, borderTopWidth: 4, borderBottomWidth: 4, borderRightWidth: 6, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: color }} />
    </View>
  );
}

function ForwardIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 17, height: 11 }}>
      <View style={{ position: 'absolute', right: 0, top: 0, width: 17, height: 11, borderColor: color, borderWidth: 2, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 4 }} />
      <View style={{ position: 'absolute', right: -1, top: -1, width: 0, height: 0, borderTopWidth: 4, borderBottomWidth: 4, borderLeftWidth: 6, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: color }} />
    </View>
  );
}

function CopyIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 15, height: 15 }}>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 11, height: 11, borderWidth: 2, borderColor: color, borderRadius: 3 }} />
      <View style={{ position: 'absolute', right: 0, bottom: 0, width: 11, height: 11, borderWidth: 2, borderColor: color, borderRadius: 3, backgroundColor: colors.s2 }} />
    </View>
  );
}

function QuickAction({ icon, label, onPress }: { icon: React.ReactNode; label: string; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      style={{ flex: 1, alignItems: 'center', gap: 7, paddingVertical: 12, paddingHorizontal: 4, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}
    >
      {icon}
      <Text style={{ fontSize: 11.5, fontFamily: fonts.bodyBold, color: colors.t2 }}>{label}</Text>
    </PressableScale>
  );
}

export function MessageActionsSheet({
  message,
  conversationId,
  client,
  onClose,
  onEdit,
  onChanged,
}: {
  message: ConversationMessage;
  conversationId: string;
  client: ApiClient;
  onClose: () => void;
  onEdit: (message: ConversationMessage) => void;
  onChanged: () => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Only an own text message confirmed by WhatsApp can be edited/deleted -
  // matches the API (needs wa_message_id, not already deleted).
  const canModify = message.author !== 'customer' && message.kind === 'text' && !!message.wa_message_id && !message.deleted_at;
  const canCopy = !!message.content && !message.deleted_at;

  async function handleCopy() {
    if (message.content) await Clipboard.setStringAsync(message.content);
    onClose();
  }

  async function handleDelete() {
    setIsSubmitting(true);
    try {
      await deleteMessage(client, conversationId, message.message_id);
      onChanged();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 40, justifyContent: 'flex-end' }}>
      <Backdrop onPress={onClose} />
      <SheetUp style={{ backgroundColor: colors.s2, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderTopColor: colors.line2, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 16 }}>
        <Grabber />
        {/* Reaction row - Track B, visual only for now. */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 5, paddingHorizontal: 4, paddingBottom: 10, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: colors.line }}>
          {REACTIONS.map((emoji) => (
            <Pressable
              key={emoji}
              accessibilityLabel={`React ${emoji}`}
              onPress={onClose}
              style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={{ fontSize: 21 }}>{emoji}</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 7, paddingHorizontal: 2, paddingBottom: 8 }}>
          {/* Reply + Forward: Track B no-ops (close for now). */}
          <QuickAction icon={<ReplyIcon color={colors.sage} />} label={L.reply} onPress={onClose} />
          <QuickAction icon={<ForwardIcon color={colors.blue} />} label={L.forward} onPress={onClose} />
          {canCopy && <QuickAction icon={<CopyIcon color={colors.t2} />} label={L.copy} onPress={() => void handleCopy()} />}
        </View>
        {canModify && (
          <Pressable onPress={() => onEdit(message)} disabled={isSubmitting} style={{ paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12 }}>
            <Text style={{ fontSize: 15, fontFamily: fonts.bodySemibold, color: colors.tx }}>{L.edit}</Text>
          </Pressable>
        )}
        {canModify && (
          <Pressable onPress={() => void handleDelete()} disabled={isSubmitting} style={{ paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, opacity: isSubmitting ? 0.5 : 1 }}>
            <Text style={{ fontSize: 15, fontFamily: fonts.bodySemibold, color: colors.danger }}>{L.delete}</Text>
          </Pressable>
        )}
        <Pressable onPress={onClose} style={{ marginTop: 6, paddingVertical: 14, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, alignItems: 'center' }}>
          <Text style={{ fontSize: 15, fontFamily: fonts.bodyBold, color: colors.t2 }}>{L.cancel}</Text>
        </Pressable>
      </SheetUp>
    </View>
  );
}

// The edit sheet (design: editOpen) - a slide-up textarea with Cancel /
// Save, reached from the actions sheet's Edit. Wired to the real
// editMessage API (outbound edit envelope).
export function EditMessageSheet({
  message,
  conversationId,
  client,
  onClose,
  onChanged,
}: {
  message: ConversationMessage;
  conversationId: string;
  client: ApiClient;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [text, setText] = useState(message.content ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSave() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setIsSubmitting(true);
    try {
      await editMessage(client, conversationId, message.message_id, trimmed);
      onChanged();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 41, justifyContent: 'flex-end' }}>
      <Backdrop onPress={onClose} />
      <SheetUp style={{ backgroundColor: colors.s2, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, borderTopColor: colors.line2, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 18 }}>
        <Grabber />
        <Text style={{ fontSize: 12.5, fontFamily: fonts.bodyBold, letterSpacing: 0.5, textTransform: 'uppercase', color: colors.t3, marginBottom: 9 }}>{L.edit_title}</Text>
        <TextInput
          style={{ minHeight: 96, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 13, paddingVertical: 12, paddingHorizontal: 14, fontSize: 14.5, lineHeight: 21, color: colors.tx, fontFamily: fonts.body, textAlignVertical: 'top' }}
          value={text}
          onChangeText={setText}
          multiline
          autoFocus
        />
        <View style={{ flexDirection: 'row', gap: 9, marginTop: 12 }}>
          <PressableScale
            onPress={onClose}
            disabled={isSubmitting}
            style={{ paddingVertical: 13, paddingHorizontal: 18, borderRadius: 13, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2 }}
          >
            <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.t2 }}>{L.cancel}</Text>
          </PressableScale>
          <PressableScale
            onPress={() => void handleSave()}
            disabled={isSubmitting || text.trim().length === 0}
            style={{ flex: 1, paddingVertical: 13, borderRadius: 13, backgroundColor: colors.sage, alignItems: 'center', opacity: isSubmitting || text.trim().length === 0 ? 0.5 : 1 }}
          >
            <Text style={{ fontSize: 14.5, fontFamily: fonts.bodyBold, color: colors.bg }}>{L.save}</Text>
          </PressableScale>
        </View>
      </SheetUp>
    </View>
  );
}
