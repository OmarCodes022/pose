import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { Service } from '../../api/services';
import { BookingSheet } from './BookingSheet';

function svc(over: Partial<Service> = {}): Service {
  return {
    service_id: 'svc-1',
    name: 'Massage',
    labels: {},
    duration_min: 60,
    buffer_min: 15,
    price_min: 70,
    price_max: null,
    ai_notes: null,
    active: true,
    sort_order: 0,
    ...over,
  };
}

const SERVICES = [svc(), svc({ service_id: 'svc-2', name: 'Réflexologie', duration_min: 45, price_min: 55 })];

// Today's date key, built the same way the component builds `selKey` for
// day index 0, so a booking dated "today" lands on the default-selected day.
function todayKey(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

async function renderSheet(over: Partial<React.ComponentProps<typeof BookingSheet>> = {}) {
  const onConfirm = jest.fn();
  const onClose = jest.fn();
  await render(
    <BookingSheet
      visible
      customerName="Camille"
      services={SERVICES}
      bookings={[]}
      addrLine="12 rue des Lilas, 75011 Paris"
      locale="en"
      onClose={onClose}
      onConfirm={onConfirm}
      {...over}
    />,
  );
  return { onConfirm, onClose };
}

describe('BookingSheet', () => {
  it('renders nothing when not visible', async () => {
    await render(
      <BookingSheet visible={false} customerName="Camille" services={SERVICES} bookings={[]} addrLine="x" locale="en" onClose={() => {}} onConfirm={() => {}} />,
    );
    expect(screen.queryByTestId('booking-sheet')).toBeNull();
  });

  it('renders the sheet, service chips, a day, the hour/minute picker and the CTA when visible', async () => {
    await renderSheet();
    expect(screen.getByTestId('booking-sheet')).toBeTruthy();
    expect(screen.getByTestId('qb-svc-svc-1')).toBeTruthy();
    expect(screen.getByTestId('qb-svc-svc-2')).toBeTruthy();
    expect(screen.getByTestId('qb-date-0')).toBeTruthy();
    // Hour picker: 09-22, no scrolling needed (replaces the old flat 28-slot list).
    expect(screen.getAllByTestId(/^qb-hour-/).length).toBe(14);
    expect(screen.getByTestId('qb-hour-09')).toBeTruthy();
    expect(screen.getByTestId('qb-hour-22')).toBeTruthy();
    // Minute picker: just the two options for the selected hour.
    expect(screen.getAllByTestId(/^qb-min-/).length).toBe(2);
    expect(screen.getByTestId('qb-min-00')).toBeTruthy();
    expect(screen.getByTestId('qb-min-30')).toBeTruthy();
    expect(screen.getByTestId('qb-cta')).toBeTruthy();
  });

  it('confirms the first service at the first free slot with the generated message and send=true', async () => {
    const { onConfirm } = await renderSheet();
    fireEvent.press(screen.getByTestId('qb-cta'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const payload = onConfirm.mock.calls[0][0];
    expect(payload.serviceId).toBe('svc-1');
    expect(payload.startsAtISO).toMatch(/^\d{4}-\d{2}-\d{2}T09:00:00\+00:00$/);
    expect(payload.message).toContain('confirmé');
    expect(payload.send).toBe(true);
  });

  it('flips the CTA label and send flag when the send toggle is turned off', async () => {
    const { onConfirm } = await renderSheet();
    expect(screen.getByText('Book & send')).toBeTruthy();
    fireEvent.press(screen.getByTestId('qb-send-toggle'));
    // Await the re-render (the toggle also kicks off an animation).
    expect(await screen.findByText('Book without sending')).toBeTruthy();
    fireEvent.press(screen.getByTestId('qb-cta'));
    expect(onConfirm.mock.calls[0][0].send).toBe(false);
  });

  it('books the picked service', async () => {
    const { onConfirm } = await renderSheet();
    fireEvent.press(screen.getByTestId('qb-svc-svc-2'));
    // The generated message re-derives from the picked service - wait for it.
    await waitFor(() => expect(String(screen.getByTestId('qb-message-input').props.value)).toContain('Réflexologie'));
    fireEvent.press(screen.getByTestId('qb-cta'));
    expect(onConfirm.mock.calls[0][0].serviceId).toBe('svc-2');
  });

  it('pins a tapped hour into the booking time', async () => {
    const { onConfirm } = await renderSheet();
    fireEvent.press(screen.getByTestId('qb-hour-10'));
    await waitFor(() => expect(String(screen.getByTestId('qb-summary-text').props.children)).toContain('10:00'));
    fireEvent.press(screen.getByTestId('qb-cta'));
    expect(onConfirm.mock.calls[0][0].startsAtISO).toContain('T10:00:00');
  });

  it('composes an hour pick and a minute pick into the booking time', async () => {
    const { onConfirm } = await renderSheet();
    fireEvent.press(screen.getByTestId('qb-hour-14'));
    // Await the hour landing before picking a minute - otherwise both taps
    // fire against the same stale render and the second setState wins alone.
    await waitFor(() => expect(String(screen.getByTestId('qb-summary-text').props.children)).toContain('14:00'));
    fireEvent.press(screen.getByTestId('qb-min-30'));
    await waitFor(() => expect(String(screen.getByTestId('qb-summary-text').props.children)).toContain('14:30'));
    fireEvent.press(screen.getByTestId('qb-cta'));
    expect(onConfirm.mock.calls[0][0].startsAtISO).toContain('T14:30:00');
  });

  it('maps the picked local day + wall-clock time straight into startsAtISO (floating +00:00, no offset)', async () => {
    const { onConfirm } = await renderSheet();
    fireEvent.press(screen.getByTestId('qb-hour-14'));
    await waitFor(() => expect(String(screen.getByTestId('qb-summary-text').props.children)).toContain('14:00'));
    fireEvent.press(screen.getByTestId('qb-min-30'));
    await waitFor(() => expect(String(screen.getByTestId('qb-summary-text').props.children)).toContain('14:30'));
    fireEvent.press(screen.getByTestId('qb-cta'));
    // Date = today's LOCAL calendar day; time = the exact wall-clock pick,
    // tagged +00:00 (the codebase's floating-wall-clock convention, mirroring
    // NewBookingScreen and read back verbatim by the API). No TZ math applied.
    expect(onConfirm.mock.calls[0][0].startsAtISO).toBe(`${todayKey()}T14:30:00+00:00`);
  });

  it('dims + dashes an hour whose every minute clashes, keeping conflict awareness on the hour picker', async () => {
    const today = todayKey();
    // A 09:00-10:00 booking clashes both 09:00 and 09:30 (with the 15-min pad),
    // so the whole 09 hour is unbookable and must read as disabled-looking.
    await renderSheet({ bookings: [{ starts_at: `${today}T09:00:00+00:00`, ends_at: `${today}T10:00:00+00:00` }] });
    const hourStyle = Object.assign({}, ...[screen.getByTestId('qb-hour-09').props.style].flat(Infinity));
    expect(hourStyle.opacity).toBe(0.45);
    expect(hourStyle.borderStyle).toBe('dashed');
  });

  it('warns, but does not block, when the picked time overlaps an existing booking', async () => {
    const today = todayKey();
    const { onConfirm } = await renderSheet({
      bookings: [{ starts_at: `${today}T08:30:00+00:00`, ends_at: `${today}T09:30:00+00:00` }],
    });
    // 09:00 sits inside the 08:30-09:30 booking plus its 15-min pad either side.
    fireEvent.press(screen.getByTestId('qb-hour-09'));
    await waitFor(() => expect(String(screen.getByTestId('qb-summary-text').props.children)).toContain('Overlaps a booking'));
    fireEvent.press(screen.getByTestId('qb-cta'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0][0].startsAtISO).toContain('T09:00:00');
  });

  it('keeps the confirmation message editable and carries the edit through to onConfirm', async () => {
    const { onConfirm } = await renderSheet();
    fireEvent.changeText(screen.getByTestId('qb-message-input'), 'Custom note for the client');
    await waitFor(() => expect(String(screen.getByTestId('qb-message-input').props.value)).toBe('Custom note for the client'));
    fireEvent.press(screen.getByTestId('qb-cta'));
    expect(onConfirm.mock.calls[0][0].message).toBe('Custom note for the client');
  });
});
