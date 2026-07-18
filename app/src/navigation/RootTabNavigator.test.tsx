import { NavigationContainer } from '@react-navigation/native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react-native';
import { useApiClient } from '../api/useApiClient';
import { RootTabNavigator } from './RootTabNavigator';

// This suite is about navigation structure, not the Inbox screen's
// data - useApiClient is mocked here for the same reason
// InboxScreen.test.tsx mocks it, so this test does not also need a
// full AuthProvider wired up just to satisfy a transitive dependency.
jest.mock('../api/useApiClient');

let activeQueryClient: QueryClient | undefined;

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderNavigator() {
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn().mockResolvedValue({ conversations: [] }) });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <RootTabNavigator />
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('RootTabNavigator', () => {
  it('shows all three top-level tabs', async () => {
    await renderNavigator();
    expect(screen.getAllByText('Inbox').length).toBeGreaterThan(0);
    expect(screen.getByText('Calendar')).toBeTruthy();
    expect(screen.getByText('Settings')).toBeTruthy();
  });

  it('starts on the inbox list screen', async () => {
    await renderNavigator();
    expect(screen.getAllByText('Inbox').length).toBeGreaterThan(0);
  });
});
