import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { fetchBookingDetail, type BookingDetail } from '../api/bookings';
import type { PendingDraft } from '../api/conversationDetail';
import { fetchCustomerDetail, type CustomerDetail } from '../api/customer';
import { approveDraft, proposeDraft, regenerateDraft, rejectDraft, sendDraft } from '../api/draftActions';
import { fetchServices, type Service } from '../api/services';
import { fetchTenantSettings, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import i18n from '../i18n';
import { ApprovalCard } from './ApprovalCard';

jest.mock('../api/draftActions');
jest.mock('../api/tenant');
jest.mock('../api/bookings');
jest.mock('../api/services');
jest.mock('../api/customer');
jest.mock('../api/useApiClient');

const onActionComplete = jest.fn();

let activeQueryClient: QueryClient | undefined;

function tenantSettings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Chez Test',
    owner_name: null,
    role: null,
    app_locale: 'fr',
    languages: ['fr'],
    default_language: 'fr',
    timezone: 'Europe/Paris',
    confirmation_window_min: 45,
    approval_timeout_min: 15,
    approval_timeout_behavior: 'hold',
    overbook_ratio: 2,
    quiet_hours: null,
    ai_personality: null,
    ai_globally_paused: false,
    addr_street: '12 rue des Lilas',
    addr_city: 'Paris',
    addr_zip: '75011',
    addr_access_txt: null,
    share_address_on_confirm: false,
    address_visibility: 'private',
    ...overrides,
  };
}

// A slot today at 15:00 local time, so the When row reads "Today · 15:00".
function todayAt(hours: number, minutes = 0): string {
  const d = new Date();
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

function bookingDetail(overrides: Partial<BookingDetail> = {}): BookingDetail {
  return {
    booking_id: 'b1',
    customer_id: 'cust1',
    customer_name: 'Jamal B.',
    service_id: 's1',
    service_name: 'Massage suédois',
    starts_at: todayAt(15),
    ends_at: todayAt(16),
    state: 'awaiting_approval',
    state_history: [],
    conversation_id: 'c1',
    ...overrides,
  };
}

function service(overrides: Partial<Service> = {}): Service {
  return {
    service_id: 's1',
    name: 'Massage suédois',
    labels: { fr: { name: 'Massage suédois' } },
    duration_min: 60,
    buffer_min: 15,
    price_min: 70,
    price_max: null,
    ai_notes: null,
    active: true,
    sort_order: 1,
    ...overrides,
  };
}

function customerDetail(overrides: Partial<CustomerDetail> = {}): CustomerDetail {
  return {
    customer_id: 'cust1',
    display_name: 'Jamal B.',
    phone_number: '+33600000023',
    tags: ['Régulier', 'Pression forte'],
    notes: null,
    vip_note: null,
    blocked: false,
    no_show_count: 1,
    expired_count: 0,
    visit_count: 14,
    bookings: [],
    ...overrides,
  };
}

// ApprovalCard reads tenant/booking/services/customer via useQuery, so every
// render needs a QueryClientProvider. Defaults model the happy path: a
// private tenant with an address, a booked slot today at 15:00 on a 60min
// 70€ service, and a regular customer with one preference tag.
function renderCard(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn() });
  (fetchTenantSettings as jest.Mock).mockResolvedValue(tenantSettings());
  (fetchBookingDetail as jest.Mock).mockResolvedValue(bookingDetail());
  (fetchServices as jest.Mock).mockResolvedValue([service()]);
  (fetchCustomerDetail as jest.Mock).mockResolvedValue(customerDetail());
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function pendingDecisionDraft(overrides: Partial<PendingDraft> = {}): PendingDraft {
  return {
    draft_id: 'd1',
    purpose: 'confirm_approve',
    path_chosen: null,
    booking_id: 'b1',
    text: 'We can confirm your appointment for Monday at 3pm.',
    service_label: 'Massage suédois',
    slot_time: todayAt(15),
    ...overrides,
  };
}

describe('ApprovalCard - state A (pending decision)', () => {
  it('renders Approve/Reject/Propose buttons and not an editable text field', async () => {
    await renderCard(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    expect(screen.getByText('Approve')).toBeTruthy();
    expect(screen.getByText('Reject')).toBeTruthy();
    expect(screen.getByText('Propose another time')).toBeTruthy();
    expect(screen.queryByDisplayValue(pendingDecisionDraft().text)).toBeNull();
  });

  it('renders the header title and the service·time chip from the draft', async () => {
    await renderCard(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    expect(screen.getByText('Confirmation request')).toBeTruthy();
    expect(screen.getByText('Massage suédois · 15:00')).toBeTruthy();
  });

  it('omits the chip when the draft carries no service label', async () => {
    await renderCard(
      <ApprovalCard
        conversationId="c1"
        draft={pendingDecisionDraft({ service_label: null, booking_id: null, slot_time: null })}
        onActionComplete={onActionComplete}
      />,
    );

    expect(screen.queryByText(/· 15:00/)).toBeNull();
  });

  it('renders the customer-says block with the name and message when provided', async () => {
    await renderCard(
      <ApprovalCard
        conversationId="c1"
        draft={pendingDecisionDraft()}
        customerMessage="I confirm for 3pm"
        customerName="Jamal B."
        onActionComplete={onActionComplete}
      />,
    );

    expect(screen.getByText('Jamal B. wrote')).toBeTruthy();
    expect(screen.getByText('I confirm for 3pm')).toBeTruthy();
  });

  it('omits the customer-says block when no customer message is passed', async () => {
    await renderCard(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    expect(screen.queryByText(/wrote$/)).toBeNull();
  });

  it('tapping Approve calls approveDraft with the right arguments and then onActionComplete + onApproved', async () => {
    (approveDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'approve' });
    const onApproved = jest.fn();
    await renderCard(
      <ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} onApproved={onApproved} />,
    );

    await act(async () => {
      fireEvent.press(screen.getByText('Approve'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(approveDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd1', 'b1');
    expect(onApproved).toHaveBeenCalled();
  });

  it('does not fire onApproved when the approve call fails', async () => {
    (approveDraft as jest.Mock).mockRejectedValue(new Error('network'));
    const onApproved = jest.fn();
    await renderCard(
      <ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} onApproved={onApproved} />,
    );

    await act(async () => {
      fireEvent.press(screen.getByText('Approve'));
    });

    await waitFor(() => expect(screen.getByText('Could not complete this action. Try again.')).toBeTruthy());
    expect(onApproved).not.toHaveBeenCalled();
    expect(onActionComplete).not.toHaveBeenCalled();
  });

  it('tapping Reject calls rejectDraft correctly and never onApproved', async () => {
    (rejectDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'reject' });
    const onApproved = jest.fn();
    await renderCard(
      <ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} onApproved={onApproved} />,
    );

    await act(async () => {
      fireEvent.press(screen.getByText('Reject'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(rejectDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd1', 'b1');
    expect(onApproved).not.toHaveBeenCalled();
  });

  it('tapping Propose new time reveals the datetime input and Send proposal calls proposeDraft with the typed value', async () => {
    (proposeDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'propose' });
    await renderCard(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    expect(screen.queryByPlaceholderText('New time, e.g. today 16:30')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('Propose another time'));
    });

    const input = screen.getByPlaceholderText('New time, e.g. today 16:30');
    await act(async () => {
      fireEvent.changeText(input, '2026-02-01T10:00:00Z');
    });

    await act(async () => {
      fireEvent.press(screen.getByText('Send'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(proposeDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd1', 'b1', '2026-02-01T10:00:00Z');
  });
});

describe('ApprovalCard - booking summary', () => {
  it('renders Service/When/Where/Price/Preferences rows from the booking, service, tenant and contact records', async () => {
    await renderCard(
      <ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} customerId="cust1" onActionComplete={onActionComplete} />,
    );

    await waitFor(() => expect(screen.getByText('Massage suédois · 60 min')).toBeTruthy());
    expect(screen.getByText('Booking summary')).toBeTruthy();
    expect(screen.getByText('Today · 15:00')).toBeTruthy();
    expect(screen.getByText('12 rue des Lilas, 75011 Paris')).toBeTruthy();
    expect(screen.getByText('70 €')).toBeTruthy();
    // The Régulier tag is filtered out of preferences.
    expect(screen.getByText('Pression forte')).toBeTruthy();
    expect(screen.queryByText(/Régulier/)).toBeNull();
    expect(screen.queryByText('Missing')).toBeNull();
    expect(screen.queryByText('Check')).toBeNull();
  });

  it('shows the Where row as MISSING with bs_where_none copy when the studio has no address', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(tenantSettings({ addr_street: null, addr_city: null }));
    await renderCard(
      <ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} customerId="cust1" onActionComplete={onActionComplete} />,
    );

    await waitFor(() => expect(screen.getByText('Massage suédois · 60 min')).toBeTruthy());
    expect(screen.getByText('Not asked yet')).toBeTruthy();
    expect(screen.getByText('Missing')).toBeTruthy();
  });

  it('shows the Where row as MISSING when only the city is on file (street alone is not enough)', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(tenantSettings({ addr_street: null, addr_city: 'Paris' }));
    await renderCard(
      <ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} customerId="cust1" onActionComplete={onActionComplete} />,
    );

    await waitFor(() => expect(screen.getByText('Massage suédois · 60 min')).toBeTruthy());
    expect(screen.getByText('Not asked yet')).toBeTruthy();
  });

  it('shows the amber MISSING tag with muted copy when the contact has no preferences', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(customerDetail({ tags: [] }));
    await renderCard(
      <ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} customerId="cust1" onActionComplete={onActionComplete} />,
    );

    // Wait for the booking + service queries too, so the only Missing left is
    // the preferences row.
    await waitFor(() => expect(screen.getByText('Massage suédois · 60 min')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('None recorded')).toBeTruthy());
    expect(screen.getByText('Missing')).toBeTruthy();
  });

  it('shows MISSING on the Price row when the service has no price on file', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([service({ price_min: null, price_max: null })]);
    await renderCard(
      <ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} customerId="cust1" onActionComplete={onActionComplete} />,
    );

    await waitFor(() => expect(screen.getByText('Not set')).toBeTruthy());
    expect(screen.getAllByText('Missing').length).toBeGreaterThanOrEqual(1);
  });

  it('shows the amber CHECK tag on When for an evening-preference client booked on a daytime slot', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(customerDetail({ tags: ['Régulier', 'Préfère le soir'] }));
    await renderCard(
      <ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} customerId="cust1" onActionComplete={onActionComplete} />,
    );

    await waitFor(() => expect(screen.getByText('Check')).toBeTruthy());
  });

  it('shows no CHECK when the evening-preference client got an evening slot', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(customerDetail({ tags: ['Préfère le soir'] }));
    (fetchBookingDetail as jest.Mock).mockResolvedValue(bookingDetail({ starts_at: todayAt(19), ends_at: todayAt(20) }));
    await renderCard(
      <ApprovalCard
        conversationId="c1"
        draft={pendingDecisionDraft({ slot_time: todayAt(19) })}
        customerId="cust1"
        onActionComplete={onActionComplete}
      />,
    );

    await waitFor(() => expect(screen.getByText('Today · 19:00')).toBeTruthy());
    expect(screen.queryByText('Check')).toBeNull();
  });

  it('renders no summary block for a draft without a booking', async () => {
    await renderCard(
      <ApprovalCard
        conversationId="c1"
        draft={pendingDecisionDraft({ booking_id: null, path_chosen: null })}
        customerId="cust1"
        onActionComplete={onActionComplete}
      />,
    );

    expect(screen.queryByText('Booking summary')).toBeNull();
  });
});

describe('ApprovalCard - state B (path already chosen)', () => {
  function chosenDraft(overrides: Partial<PendingDraft> = {}): PendingDraft {
    return {
      draft_id: 'd2',
      purpose: 'confirm_approve',
      path_chosen: 'approve',
      booking_id: 'b1',
      text: 'Your appointment is confirmed for Monday at 3pm.',
      service_label: 'Massage suédois',
      slot_time: todayAt(15),
      ...overrides,
    };
  }

  it('renders an editable text field pre-filled with draft.text and not the decision buttons', async () => {
    await renderCard(<ApprovalCard conversationId="c1" draft={chosenDraft()} onActionComplete={onActionComplete} />);

    expect(screen.getByDisplayValue(chosenDraft().text)).toBeTruthy();
    expect(screen.queryByText('Approve')).toBeNull();
    expect(screen.queryByText('Reject')).toBeNull();
  });

  it('editing the text field then tapping Send calls sendDraft with the edited text', async () => {
    (sendDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'send' });
    await renderCard(<ApprovalCard conversationId="c1" draft={chosenDraft()} onActionComplete={onActionComplete} />);

    const input = screen.getByDisplayValue(chosenDraft().text);
    await act(async () => {
      fireEvent.changeText(input, 'Edited reply text.');
    });

    await act(async () => {
      fireEvent.press(screen.getByText('Send reply'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(sendDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd2', 'Edited reply text.');
  });

  it('tapping Regenerate with a typed instruction calls regenerateDraft with that instruction', async () => {
    (regenerateDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'regenerate' });
    await renderCard(<ApprovalCard conversationId="c1" draft={chosenDraft()} onActionComplete={onActionComplete} />);

    const instructionInput = screen.getByPlaceholderText('Tell the AI how to adjust…');
    await act(async () => {
      fireEvent.changeText(instructionInput, 'Make it shorter.');
    });

    await act(async () => {
      fireEvent.press(screen.getByText('Regenerate'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(regenerateDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd2', 'Make it shorter.');
  });

  it('shows an error message and does not call onActionComplete when the action promise rejects', async () => {
    (sendDraft as jest.Mock).mockRejectedValue(new Error('network error'));
    await renderCard(<ApprovalCard conversationId="c1" draft={chosenDraft()} onActionComplete={onActionComplete} />);

    await act(async () => {
      fireEvent.press(screen.getByText('Send reply'));
    });

    await waitFor(() => expect(screen.getByText('Could not complete this action. Try again.')).toBeTruthy());
    expect(onActionComplete).not.toHaveBeenCalled();
  });

  it('renders state B for a language_gate draft with no booking_id and no path_chosen', async () => {
    const draft = chosenDraft({
      purpose: 'language_gate',
      path_chosen: null,
      booking_id: null,
      service_label: null,
      slot_time: null,
      text: 'Please confirm your preferred language.',
    });
    await renderCard(<ApprovalCard conversationId="c1" draft={draft} onActionComplete={onActionComplete} />);

    expect(screen.getByDisplayValue(draft.text)).toBeTruthy();
    expect(screen.queryByText('Approve')).toBeNull();
    expect(screen.getByText('Send reply')).toBeTruthy();
  });
});

const NOTE = 'Address is shared automatically once you approve';

describe('ApprovalCard - address auto-share note', () => {
  it('shows the note in private mode with a street + city on file on a pending-decision card', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(
      tenantSettings({ address_visibility: 'private', addr_street: '12 rue des Lilas', addr_city: 'Paris' }),
    );
    await renderCard(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    await waitFor(() => expect(screen.getByText(NOTE)).toBeTruthy());
  });

  it('hides the note in public mode', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(
      tenantSettings({ address_visibility: 'public', addr_street: '12 rue des Lilas', addr_city: 'Paris' }),
    );
    await renderCard(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    // Let the tenant query resolve, then assert the note never appears.
    await waitFor(() => expect(screen.getByText('Approve')).toBeTruthy());
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('hides the note when there is no address, even in private mode', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(
      tenantSettings({ address_visibility: 'private', addr_street: null, addr_city: null }),
    );
    await renderCard(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    await waitFor(() => expect(screen.getByText('Approve')).toBeTruthy());
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it('hides the note when only the street is on file (city alone completes it, street alone does not)', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(
      tenantSettings({ address_visibility: 'private', addr_street: '12 rue des Lilas', addr_city: null }),
    );
    await renderCard(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    await waitFor(() => expect(screen.getByText('Approve')).toBeTruthy());
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});

// Every string on this card resolves through t(); switching the active
// language must fully repaint it in French, never silently keep an English
// string (a missing-key fallback would be invisible otherwise, since the
// English and French copy differ everywhere checked here).
describe('ApprovalCard - French locale (no fallback leakage)', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('renders the title, summary labels and action buttons in French', async () => {
    await i18n.changeLanguage('fr');
    await renderCard(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    await waitFor(() => expect(screen.getByText('Demande de confirmation')).toBeTruthy());
    expect(screen.getByText('Récapitulatif')).toBeTruthy();
    expect(screen.getByText('Prestation')).toBeTruthy();
    expect(screen.getByText('Quand')).toBeTruthy();
    expect(screen.getByText('Lieu')).toBeTruthy();
    expect(screen.getByText('Tarif')).toBeTruthy();
    expect(screen.getByText('Valider')).toBeTruthy();
    expect(screen.getByText('Refuser')).toBeTruthy();
    expect(screen.getByText('Proposer un autre horaire')).toBeTruthy();

    expect(screen.queryByText('Confirmation request')).toBeNull();
    expect(screen.queryByText('Approve')).toBeNull();
    expect(screen.queryByText('Reject')).toBeNull();
    expect(screen.queryByText('Propose another time')).toBeNull();
  });
});
