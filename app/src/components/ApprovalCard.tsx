import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { fetchBookingDetail } from '../api/bookings';
import type { PendingDraft } from '../api/conversationDetail';
import { fetchCustomerDetail } from '../api/customer';
import { approveDraft, proposeDraft, regenerateDraft, rejectDraft, sendDraft } from '../api/draftActions';
import { fetchServices } from '../api/services';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { PressableScale, PulseDot } from './anim';
import { MapPinGlyph } from './Glyphs';
import { colors, em, fonts, radius, shadows } from '../theme';

interface ApprovalCardProps {
  conversationId: string;
  draft: PendingDraft;
  /** Lets the card pull preferences off the real contact record. */
  customerId?: string;
  customerMessage?: string;
  customerName?: string;
  onActionComplete: () => void;
  /** Fired only when the approve path succeeds (drives the confirmed pill). */
  onApproved?: () => void;
}

// The in-thread confirmation-request card, ported value-for-value from the
// posé prototype (cardActive): amber border + the big shadow, pulsing-dot
// header with a service·time chip, the booking summary judged against the
// contact record (MISSING / CHECK tags), the client's quoted message, the
// sage AI draft, the blue address-sharing note, then Approve / Reject /
// Propose another time. The edit path swaps in the textarea + "tell the AI
// how to adjust" input + Regenerate + Send. All mutations are the real
// draftActions API.
const L = {
  appr_title: 'Confirmation request',
  appr_summary: 'Booking summary',
  bs_service: 'Service',
  bs_when: 'When',
  bs_price: 'Price',
  bs_prefs: 'Preferences',
  bs_prefs_none: 'None recorded',
  appr_missing: 'Missing',
  appr_conflict: 'Check',
  appr_draft: 'AI-drafted reply',
  appr_approve: 'Approve',
  appr_reject: 'Reject',
  appr_propose: 'Propose another time',
  propose_ph: 'New time, e.g. today 16:30',
  send_proposal: 'Send',
  regen_ph: 'Tell the AI how to adjust…',
  regen: 'Regenerate',
  send: 'Send reply',
  addr_card_note: 'Address is shared automatically once you approve',
  today: 'Today',
  tomorrow: 'Tomorrow',
  value_unset: 'Not set',
} as const;

const LABEL = {
  fontSize: 10.5,
  fontFamily: fonts.bodyBold,
  letterSpacing: em(10.5, 0.05),
  textTransform: 'uppercase' as const,
  color: colors.t3,
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

function formatSlotTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

// "Today · 15:00" like the prototype; real slots may also land tomorrow /
// later this week / further out.
function formatSlotDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(d) - startOf(new Date())) / 86400000);
  if (diffDays === 0) return L.today;
  if (diffDays === 1) return L.tomorrow;
  if (diffDays > 1 && diffDays < 7) return WEEKDAYS[d.getDay()];
  return `${d.getDate().toString().padStart(2, '0')}-${(d.getMonth() + 1).toString().padStart(2, '0')}`;
}

// Same price formatting the Services screen uses.
function priceLabel(min: number | null, max: number | null): string | null {
  if (min === null) return null;
  if (max !== null && max !== min) return `${min}–${max} €`;
  return `${min} €`;
}

interface SummaryRow {
  label: string;
  value: string;
  missing?: boolean;
  conflict?: boolean;
}

export function ApprovalCard({ conversationId, draft, customerId, customerMessage, customerName, onActionComplete, onApproved }: ApprovalCardProps) {
  const client = useApiClient();
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  const bookingId = draft.booking_id;
  // The summary judges the booking against the real records: the booking row
  // (slot + service), the service (duration + price) and the contact (tags
  // as preferences). Each is nullable-safe so a partial record surfaces as
  // MISSING instead of a blank.
  const { data: booking } = useQuery({
    queryKey: ['booking', bookingId],
    queryFn: () => fetchBookingDetail(client, bookingId as string),
    enabled: !!bookingId,
  });
  const { data: services } = useQuery({ queryKey: ['services'], queryFn: () => fetchServices(client), enabled: !!bookingId });
  const { data: customer } = useQuery({
    queryKey: ['customer', customerId],
    queryFn: () => fetchCustomerDetail(client, customerId as string),
    enabled: !!customerId,
  });
  // The "shared automatically" note only holds in private mode with an
  // address on file, matching the backend's address_share follow-up:
  // public mode never attaches the address to a confirmation, and with no
  // address there is nothing to send.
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

  async function runAction(action: () => Promise<unknown>, onSuccess?: () => void) {
    setIsSubmitting(true);
    setHasError(false);
    try {
      await action();
      onSuccess?.();
      onActionComplete();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleApprove() {
    if (!bookingId) return;
    void runAction(() => approveDraft(client, conversationId, draft.draft_id, bookingId), onApproved);
  }

  function handleReject() {
    if (!bookingId) return;
    void runAction(() => rejectDraft(client, conversationId, draft.draft_id, bookingId));
  }

  function handleSendProposal() {
    if (!bookingId) return;
    void runAction(() => proposeDraft(client, conversationId, draft.draft_id, bookingId, proposedStartsAt));
  }

  function handleRegenerate() {
    void runAction(() => regenerateDraft(client, conversationId, draft.draft_id, regenerateInstruction));
  }

  function handleSend() {
    void runAction(() => sendDraft(client, conversationId, draft.draft_id, editableText));
  }

  // ---- Booking summary rows (contact-record driven) ----
  const prefs = (customer?.tags ?? []).filter((t) => !/régulier|regular/i.test(t));
  const serviceRecord = booking ? services?.find((s) => s.service_id === booking.service_id) : undefined;
  const serviceName = booking?.service_name ?? draft.service_label;
  const serviceValue = serviceName ? (serviceRecord ? `${serviceName} · ${serviceRecord.duration_min} min` : serviceName) : null;
  const startsAt = booking?.starts_at ?? draft.slot_time;
  const whenValue = startsAt ? `${formatSlotDay(startsAt)} · ${formatSlotTime(startsAt)}` : null;
  // The judgement call the card exists for: the client prefers evenings but
  // the AI picked a daytime slot -> amber CHECK on the When row.
  const eveningPref = prefs.some((t) => /soir|evening/i.test(t));
  const whenConflict = eveningPref && !!startsAt && new Date(startsAt).getHours() < 18;
  const priceValue = serviceRecord ? priceLabel(serviceRecord.price_min, serviceRecord.price_max) : null;
  const summaryRows: SummaryRow[] = bookingId
    ? [
        { label: L.bs_service, value: serviceValue ?? L.value_unset, missing: !serviceValue },
        { label: L.bs_when, value: whenValue ?? L.value_unset, missing: !whenValue, conflict: whenConflict },
        { label: L.bs_price, value: priceValue ?? L.value_unset, missing: !priceValue },
        { label: L.bs_prefs, value: prefs.length ? prefs.join(' · ') : L.bs_prefs_none, missing: prefs.length === 0 },
      ]
    : [];

  const chipService = draft.service_label ?? booking?.service_name ?? null;
  const chipLabel = chipService && startsAt ? `${chipService} · ${formatSlotTime(startsAt)}` : chipService;

  return (
    <View
      style={{
        alignSelf: 'stretch',
        marginTop: 4,
        borderRadius: 18,
        backgroundColor: colors.s2,
        borderWidth: 1,
        borderColor: 'rgba(226,192,138,0.34)',
        overflow: 'hidden',
        boxShadow: shadows.approval,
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
        <PulseDot size={8} color={colors.amber} duration={1800} />
        <Text style={{ flex: 1, fontSize: 12.5, fontFamily: fonts.bodyBold, letterSpacing: em(12.5, 0.02), color: colors.amber }}>
          {L.appr_title}
        </Text>
        {chipLabel ? (
          <Text
            style={{
              fontSize: 11,
              fontFamily: fonts.bodySemibold,
              color: colors.t2,
              backgroundColor: colors.s1,
              borderWidth: 1,
              borderColor: colors.line,
              paddingVertical: 3,
              paddingHorizontal: 8,
              borderRadius: 8,
              overflow: 'hidden',
            }}
          >
            {chipLabel}
          </Text>
        ) : null}
      </View>

      <View style={{ paddingVertical: 14, paddingHorizontal: 15, gap: 12 }}>
        {summaryRows.length > 0 && (
          <View style={{ gap: 5 }}>
            <Text style={LABEL}>{L.appr_summary}</Text>
            <View style={{ backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingVertical: 4, paddingHorizontal: 12 }}>
              {summaryRows.map((row, i) => (
                <View
                  key={row.label}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'baseline',
                    gap: 10,
                    paddingVertical: 7,
                    borderBottomWidth: 1,
                    borderBottomColor: i === summaryRows.length - 1 ? 'transparent' : colors.line,
                  }}
                >
                  <Text style={{ width: 74, fontSize: 11.5, fontFamily: fonts.bodySemibold, color: colors.t3 }}>{row.label}</Text>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 13.5,
                      fontFamily: fonts.bodySemibold,
                      lineHeight: 18,
                      color: row.missing ? colors.t3 : row.conflict ? colors.amber : colors.tx,
                    }}
                  >
                    {row.value}
                  </Text>
                  {row.missing && <SummaryTag label={L.appr_missing} />}
                  {row.conflict && <SummaryTag label={L.appr_conflict} />}
                </View>
              ))}
            </View>
          </View>
        )}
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
            {showAddressNote && (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 9,
                  paddingVertical: 9,
                  paddingHorizontal: 12,
                  borderRadius: 11,
                  backgroundColor: colors.blueDim,
                  borderWidth: 1,
                  borderColor: 'rgba(157,180,208,0.24)',
                }}
              >
                <MapPinGlyph size={19} color={colors.blue} dotColor={colors.s2} />
                <Text style={{ flex: 1, fontSize: 12, fontFamily: fonts.bodySemibold, color: colors.blue, lineHeight: 16 }}>{L.addr_card_note}</Text>
              </View>
            )}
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
    </View>
  );
}

// The uppercase amber MISSING / CHECK tag on a summary row.
function SummaryTag({ label }: { label: string }) {
  return (
    <Text
      style={{
        fontSize: 10,
        fontFamily: fonts.bodyBold,
        letterSpacing: em(10, 0.04),
        textTransform: 'uppercase',
        color: colors.amber,
        backgroundColor: colors.amberDim,
        paddingVertical: 3,
        paddingHorizontal: 7,
        borderRadius: 6,
        overflow: 'hidden',
      }}
    >
      {label}
    </Text>
  );
}
