import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import {
  createException,
  createRule,
  deleteException,
  deleteRule,
  fetchAvailability,
  updateRule,
} from '../api/availability';
import { useApiClient } from '../api/useApiClient';
import { HoursScreen } from './HoursScreen';

const Stack = createNativeStackNavigator();

jest.mock('../api/useApiClient');
jest.mock('../api/availability');

let activeQueryClient: QueryClient | undefined;

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderHours() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Hours" component={HoursScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('HoursScreen', () => {
  it('shows each weekday with its interval pill or an italic Closed', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [{ rule_id: 'r1', weekday: 0, start_time: '09:00:00', end_time: '18:00:00', service_id: null }],
      exceptions: [],
    });

    await renderHours();

    await waitFor(() => expect(screen.getByText('Monday')).toBeTruthy());
    expect(screen.getByText('09:00 – 18:00')).toBeTruthy();
    // Days with no rule (e.g. Sunday) read "Closed".
    expect(screen.getByText('Sunday')).toBeTruthy();
    expect(screen.getAllByText('Closed').length).toBeGreaterThan(0);
  });

  it('shows an error state when the request fails', async () => {
    (fetchAvailability as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderHours();

    await waitFor(() => expect(screen.getByText('Could not load hours.')).toBeTruthy());
  });

  it('renders exceptions with their date range and span', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [],
      exceptions: [{ exception_id: 'e1', date_from: '2026-12-25', date_to: '2026-12-25', kind: 'closed', intervals: null }],
    });

    await renderHours();

    await waitFor(() => expect(screen.getByText('25 Dec 2026')).toBeTruthy());
    expect(screen.getByText('1 day')).toBeTruthy();
  });

  it('formats a multi-day exception range and span', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [],
      exceptions: [{ exception_id: 'e2', date_from: '2026-08-10', date_to: '2026-08-24', kind: 'closed', intervals: null }],
    });

    await renderHours();

    await waitFor(() => expect(screen.getByText('10 Aug 2026 – 24 Aug 2026')).toBeTruthy());
    expect(screen.getByText('15 days')).toBeTruthy();
  });

  it('editing a weekday updates the existing rule', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [{ rule_id: 'r1', weekday: 0, start_time: '09:00:00', end_time: '18:00:00', service_id: null }],
      exceptions: [],
    });
    (updateRule as jest.Mock).mockResolvedValue({});

    await renderHours();

    await waitFor(() => expect(screen.getByText('Monday')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Monday'));
    });

    const start = screen.getByLabelText('Monday interval 1 start');
    await act(async () => {
      fireEvent.changeText(start, '10:30');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });

    await waitFor(() =>
      expect(updateRule).toHaveBeenCalledWith(expect.anything(), 'r1', {
        start_time: '10:30:00',
        end_time: '18:00:00',
      }),
    );
  });

  it('adding an interval to a Closed day creates a rule for that weekday', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({ weekly_rules: [], exceptions: [] });
    (createRule as jest.Mock).mockResolvedValue({});

    await renderHours();

    await waitFor(() => expect(screen.getByText('Sunday')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Sunday'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('+ Add interval'));
    });
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Sunday interval 1 start'), '09:00');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Sunday interval 1 end'), '17:00');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });

    await waitFor(() =>
      // Sunday is weekday index 6 in the Monday-first layout.
      expect(createRule).toHaveBeenCalledWith(expect.anything(), {
        weekday: 6,
        start_time: '09:00:00',
        end_time: '17:00:00',
      }),
    );
  });

  it('removing every interval and saving deletes the rule (day becomes Closed)', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [{ rule_id: 'r1', weekday: 0, start_time: '09:00:00', end_time: '18:00:00', service_id: null }],
      exceptions: [],
    });
    (deleteRule as jest.Mock).mockResolvedValue(undefined);

    await renderHours();

    await waitFor(() => expect(screen.getByText('Monday')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Monday'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Remove Monday interval 1'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Set closed'));
    });

    await waitFor(() => expect(deleteRule).toHaveBeenCalledWith(expect.anything(), 'r1'));
  });

  it('rejects an invalid time without calling the API', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [{ rule_id: 'r1', weekday: 0, start_time: '09:00:00', end_time: '18:00:00', service_id: null }],
      exceptions: [],
    });

    await renderHours();

    await waitFor(() => expect(screen.getByText('Monday')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Monday'));
    });
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('Monday interval 1 start'), '99:99');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });

    await waitFor(() => expect(screen.getByText('Use a valid 24h time like 09:00.')).toBeTruthy());
    expect(updateRule).not.toHaveBeenCalled();
  });

  it('Edit all applies the chosen interval to every weekday (clears old rules, creates 7 days)', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [
        { rule_id: 'r1', weekday: 0, start_time: '09:00:00', end_time: '18:00:00', service_id: null },
        { rule_id: 'r2', weekday: 2, start_time: '10:00:00', end_time: '16:00:00', service_id: null },
      ],
      exceptions: [],
    });
    (createRule as jest.Mock).mockResolvedValue({});
    (deleteRule as jest.Mock).mockResolvedValue(undefined);

    await renderHours();

    await waitFor(() => expect(screen.getByText('Monday')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Edit all days'));
    });
    // Warns that it overwrites everything.
    expect(screen.getByText('This overwrites the hours on every day of the week.')).toBeTruthy();

    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('All days interval 1 start'), '08:00');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('All days interval 1 end'), '20:00');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save all days'));
    });

    // Both pre-existing rules are cleared first.
    await waitFor(() => expect(deleteRule).toHaveBeenCalledWith(expect.anything(), 'r1'));
    expect(deleteRule).toHaveBeenCalledWith(expect.anything(), 'r2');
    // Then the one interval is created for each of the 7 weekdays (0-6).
    await waitFor(() => expect(createRule).toHaveBeenCalledTimes(7));
    for (let weekday = 0; weekday < 7; weekday++) {
      expect(createRule).toHaveBeenCalledWith(expect.anything(), { weekday, start_time: '08:00:00', end_time: '20:00:00' });
    }
  });

  it('Set all closed clears every weekday rule and creates none', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [
        { rule_id: 'r1', weekday: 0, start_time: '09:00:00', end_time: '18:00:00', service_id: null },
        { rule_id: 'r2', weekday: 5, start_time: '10:00:00', end_time: '16:00:00', service_id: null },
      ],
      exceptions: [],
    });
    (createRule as jest.Mock).mockResolvedValue({});
    (deleteRule as jest.Mock).mockResolvedValue(undefined);

    await renderHours();

    await waitFor(() => expect(screen.getByText('Monday')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Edit all days'));
    });
    // Remove the seeded interval so the day set is empty -> "Set all closed".
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Remove All days interval 1'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Set all closed'));
    });

    await waitFor(() => expect(deleteRule).toHaveBeenCalledWith(expect.anything(), 'r1'));
    expect(deleteRule).toHaveBeenCalledWith(expect.anything(), 'r2');
    expect(createRule).not.toHaveBeenCalled();
  });

  it('Edit all rejects an invalid time without touching the API', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [{ rule_id: 'r1', weekday: 0, start_time: '09:00:00', end_time: '18:00:00', service_id: null }],
      exceptions: [],
    });

    await renderHours();

    await waitFor(() => expect(screen.getByText('Monday')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Edit all days'));
    });
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText('All days interval 1 start'), '99:99');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save all days'));
    });

    await waitFor(() => expect(screen.getByText('Use a valid 24h time like 09:00.')).toBeTruthy());
    expect(deleteRule).not.toHaveBeenCalled();
    expect(createRule).not.toHaveBeenCalled();
  });

  it('deletes an existing exception via its delete control', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({
      weekly_rules: [],
      exceptions: [{ exception_id: 'e1', date_from: '2026-12-25', date_to: '2026-12-25', kind: 'closed', intervals: null }],
    });
    (deleteException as jest.Mock).mockResolvedValue(undefined);

    await renderHours();

    await waitFor(() => expect(screen.getByText('25 Dec 2026')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Delete exception 25 Dec 2026'));
    });

    await waitFor(() => expect(deleteException).toHaveBeenCalledWith(expect.anything(), 'e1'));
  });

  it('revealing the + Exceptions form and submitting calls createException', async () => {
    (fetchAvailability as jest.Mock).mockResolvedValue({ weekly_rules: [], exceptions: [] });
    (createException as jest.Mock).mockResolvedValue({});

    await renderHours();

    await waitFor(() => expect(screen.getByText('+ Exceptions')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('+ Exceptions'));
    });

    const dateInputs = screen.getAllByPlaceholderText('2026-12-25');
    await act(async () => {
      fireEvent.changeText(dateInputs[0], '2026-12-25');
    });
    await act(async () => {
      fireEvent.changeText(dateInputs[1], '2026-12-26');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Add exception'));
    });

    await waitFor(() =>
      expect(createException).toHaveBeenCalledWith(expect.anything(), {
        date_from: '2026-12-25',
        date_to: '2026-12-26',
        kind: 'closed',
      }),
    );
  });
});
