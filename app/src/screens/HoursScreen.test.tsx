import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createException, fetchAvailability } from '../api/availability';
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
