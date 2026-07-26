import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { PendingDraft } from '../api/conversationDetail';
import { approveDraft, proposeDraft, regenerateDraft, rejectDraft, sendDraft } from '../api/draftActions';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { FadeSlideIn, PressableScale, PulseView } from './anim';
import { colors, fonts, radius } from '../theme';

interface ApprovalCardProps {
  conversationId: string;
  draft: PendingDraft;
  customerMessage?: string;
  customerName?: string;
  onActionComplete: () => void;
}

// Ported 1:1 from the posé draft-approval card. Two states, matching the
// prototype: a decision card (approve / reject / propose another time) and
// a send card (editable draft + regenerate + send reply). All data and
// mutations are the real draftActions API — only the presentation changed.
const L = {
  appr_title: 'Confirmation request',
  appr_draft: 'AI-drafted reply',
  appr_approve: 'Approve',
  appr_reject: 'Reject',
  appr_propose: 'Propose another time',
  propose_ph: 'New time, e.g. today 16:30',
  send_proposal: 'Send',
  regen_ph: 'Tell the AI how to adjust…',
  regen: 'Regenerate',
  send: 'Send reply',
  address_auto: 'Address is shared automatically once you approve',
} as const;

const LABEL = { fontSize: 10.5, fontFamily: fonts.bodyBold, letterSpacing: 0.5, textTransform: 'uppercase' as const, color: colors.t3 };

export function ApprovalCard({ conversationId, draft, customerMessage, customerName, onActionComplete }: ApprovalCardProps) {
  const client = useApiClient();
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  // The "shared automatically" note only holds in private mode with an
  // address on file: public mode never attaches the address to a
  // confirmation, and with no address there is nothing to send.
  const showAddressNote = (tenant?.address_visibility ?? 'private') === 'private' && !!tenant?.business_address;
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
    <FadeSlideIn
      duration={220}
      style={{
        alignSelf: 'stretch',
        marginTop: 4,
        borderRadius: 18,
        backgroundColor: colors.s2,
        borderWidth: 1,
        borderColor: 'rgba(226,192,138,0.34)',
        overflow: 'hidden',
        // Design box-shadow: 0 20px 44px -26px rgba(0,0,0,.85).
        shadowColor: '#000',
        shadowOpacity: 0.6,
        shadowRadius: 22,
        shadowOffset: { width: 0, height: 16 },
        elevation: 10,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingVertical: 12,
          paddingHorizontal: 15,
          backgroundColor: colors.amberDim,
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        }}
      >
        <PulseView period={1800} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.amber }} />
        <Text style={{ flex: 1, fontSize: 12.5, fontFamily: fonts.bodyBold, letterSpacing: 0.25, color: colors.amber }}>
          {L.appr_title}
        </Text>
      </View>

      <View style={{ paddingVertical: 14, paddingHorizontal: 15, gap: 12 }}>
        {customerMessage ? (
          <View style={{ gap: 5 }}>
            <Text style={LABEL}>{customerName ? `${customerName} wrote` : 'Customer wrote'}</Text>
            <View style={{ backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingVertical: 9, paddingHorizontal: 12 }}>
              <Text style={{ fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>{customerMessage}</Text>
            </View>
          </View>
        ) : null}
        {isPendingDecision ? (
          <>
            <View style={{ gap: 5 }}>
              <Text style={LABEL}>{L.appr_draft}</Text>
              <View style={{ backgroundColor: colors.sageDim, borderWidth: 1, borderColor: 'rgba(168,198,160,0.3)', borderRadius: 12, paddingVertical: 10, paddingHorizontal: 13 }}>
                <Text style={{ fontSize: 14, lineHeight: 20, color: colors.tx, fontFamily: fonts.body }}>{draft.text}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <PressableScale
                onPress={handleApprove}
                disabled={isSubmitting}
                style={{ flex: 1, paddingVertical: 12, borderRadius: 12, backgroundColor: colors.sage, alignItems: 'center' }}
              >
                <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: colors.bg }}>{L.appr_approve}</Text>
              </PressableScale>
              <PressableScale
                onPress={handleReject}
                disabled={isSubmitting}
                style={{ paddingVertical: 12, paddingHorizontal: 15, borderRadius: 12, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2, alignItems: 'center' }}
              >
                <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.danger }}>{L.appr_reject}</Text>
              </PressableScale>
            </View>
            <PressableScale
              onPress={() => setShowProposeInput(true)}
              disabled={isSubmitting}
              style={{ paddingVertical: 11, borderRadius: 12, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{L.appr_propose}</Text>
            </PressableScale>
            {showProposeInput && (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  style={{ flex: 1, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 12, fontSize: 13, color: colors.tx, fontFamily: fonts.body }}
                  placeholder={L.propose_ph}
                  placeholderTextColor={colors.t3}
                  value={proposedStartsAt}
                  onChangeText={setProposedStartsAt}
                />
                <PressableScale
                  onPress={handleSendProposal}
                  disabled={isSubmitting}
                  style={{ paddingHorizontal: 15, justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.blue }}
                >
                  <Text style={{ fontSize: 13, fontFamily: fonts.bodyBold, color: colors.bg }}>{L.send_proposal}</Text>
                </PressableScale>
              </View>
            )}
            {showAddressNote && (
              <Text style={{ fontSize: 12, color: colors.t3, fontFamily: fonts.body, textAlign: 'center' }}>{L.address_auto}</Text>
            )}
          </>
        ) : (
          <>
            <TextInput
              style={{ minHeight: 82, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 13, fontSize: 14, lineHeight: 20, color: colors.tx, fontFamily: fonts.body, textAlignVertical: 'top' }}
              multiline
              value={editableText}
              onChangeText={setEditableText}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                style={{ flex: 1, minWidth: 0, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 12, fontSize: 13, color: colors.tx, fontFamily: fonts.body }}
                placeholder={L.regen_ph}
                placeholderTextColor={colors.t3}
                value={regenerateInstruction}
                onChangeText={setRegenerateInstruction}
              />
              <PressableScale
                onPress={handleRegenerate}
                disabled={isSubmitting}
                style={{ paddingHorizontal: 13, justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2 }}
              >
                <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.t2 }}>{L.regen}</Text>
              </PressableScale>
            </View>
            <PressableScale
              onPress={handleSend}
              disabled={isSubmitting}
              style={{ paddingVertical: 12, borderRadius: 12, backgroundColor: colors.sage, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: colors.bg }}>{L.send}</Text>
            </PressableScale>
          </>
        )}
        {hasError && <Text style={{ fontSize: 13, color: colors.danger, fontFamily: fonts.body }}>Could not complete this action. Try again.</Text>}
      </View>
    </FadeSlideIn>
  );
}
