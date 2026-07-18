import { useState } from 'react';
import { Button, StyleSheet, Text, TextInput, View } from 'react-native';
import type { PendingDraft } from '../api/conversationDetail';
import { approveDraft, proposeDraft, regenerateDraft, rejectDraft, sendDraft } from '../api/draftActions';
import { useApiClient } from '../api/useApiClient';

interface ApprovalCardProps {
  conversationId: string;
  draft: PendingDraft;
  onActionComplete: () => void;
}

export function ApprovalCard({ conversationId, draft, onActionComplete }: ApprovalCardProps) {
  const client = useApiClient();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [showProposeInput, setShowProposeInput] = useState(false);
  const [proposedStartsAt, setProposedStartsAt] = useState('');
  const [editableText, setEditableText] = useState(draft.text);
  const [regenerateInstruction, setRegenerateInstruction] = useState('');
  const [syncedDraft, setSyncedDraft] = useState(draft);

  // Resync local editable text whenever the parent hands us a new/updated
  // draft (e.g. after a regenerate), without the cascading-render issue of
  // doing this in an effect - adjust state directly during render instead.
  if (syncedDraft.draft_id !== draft.draft_id || syncedDraft.text !== draft.text) {
    setSyncedDraft(draft);
    setEditableText(draft.text);
  }

  // language_gate drafts have no booking to act on, so there is nothing to
  // approve/reject/propose - they go straight to the editable/send state.
  const isPendingDecision = draft.path_chosen === null && draft.booking_id !== null;

  async function runAction(action: () => Promise<unknown>) {
    setIsSubmitting(true);
    setHasError(false);
    try {
      await action();
      onActionComplete();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleApprove() {
    const bookingId = draft.booking_id;
    if (!bookingId) return;
    void runAction(() => approveDraft(client, conversationId, draft.draft_id, bookingId));
  }

  function handleReject() {
    const bookingId = draft.booking_id;
    if (!bookingId) return;
    void runAction(() => rejectDraft(client, conversationId, draft.draft_id, bookingId));
  }

  function handleSendProposal() {
    const bookingId = draft.booking_id;
    if (!bookingId) return;
    void runAction(() => proposeDraft(client, conversationId, draft.draft_id, bookingId, proposedStartsAt));
  }

  function handleRegenerate() {
    void runAction(() => regenerateDraft(client, conversationId, draft.draft_id, regenerateInstruction));
  }

  function handleSend() {
    void runAction(() => sendDraft(client, conversationId, draft.draft_id, editableText));
  }

  return (
    <View style={styles.container}>
      {isPendingDecision ? (
        <>
          <Text style={styles.draftText}>{draft.text}</Text>
          <View style={styles.buttonRow}>
            <Button title="Approve" onPress={handleApprove} disabled={isSubmitting} />
            <Button title="Reject" onPress={handleReject} disabled={isSubmitting} />
            <Button title="Propose new time" onPress={() => setShowProposeInput(true)} disabled={isSubmitting} />
          </View>
          {showProposeInput && (
            <View style={styles.proposeRow}>
              <TextInput
                style={styles.input}
                placeholder="2026-01-02T15:00:00Z"
                value={proposedStartsAt}
                onChangeText={setProposedStartsAt}
              />
              <Button title="Send proposal" onPress={handleSendProposal} disabled={isSubmitting} />
            </View>
          )}
        </>
      ) : (
        <>
          <TextInput style={styles.textArea} multiline value={editableText} onChangeText={setEditableText} />
          <View style={styles.regenerateRow}>
            <TextInput
              style={styles.input}
              placeholder="Instruction for regeneration"
              value={regenerateInstruction}
              onChangeText={setRegenerateInstruction}
            />
            <Button title="Regenerate" onPress={handleRegenerate} disabled={isSubmitting} />
          </View>
          <Button title="Send" onPress={handleSend} disabled={isSubmitting} />
        </>
      )}
      {hasError && <Text style={styles.error}>Could not complete this action. Try again.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 12,
  },
  draftText: {
    fontSize: 15,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
  },
  proposeRow: {
    gap: 8,
  },
  textArea: {
    minHeight: 80,
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  regenerateRow: {
    gap: 8,
  },
  input: {
    fontSize: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
});
