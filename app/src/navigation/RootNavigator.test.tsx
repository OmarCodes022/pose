import { NavigationContainer } from '@react-navigation/native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ApiError } from '../api/client';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { RootNavigator } from './RootNavigator';

jest.mock('../auth/AuthContext');
jest.mock('../api/useApiClient');
jest.mock('../api/tenant');

// RootTabNavigator pulls in every screen in the app - mocked to a
// marker so this file tests RootNavigator's own gating logic, not
// the whole app tree underneath it. Jest hoists jest.mock() above
// imports, but allows referencing identifiers prefixed with "mock"
// across that boundary.
function mockRootTabNavigator() {
  return <Text>root-tabs</Text>;
}
jest.mock('./RootTabNavigator', () => ({ RootTabNavigator: mockRootTabNavigator }));

let activeQueryClient: QueryClient | undefined;

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

async function renderRoot() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <RootNavigator />
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

// The signed-out -> LoginScreen path is already covered end to end by
// App.test.tsx against the real AuthProvider - this file focuses on
// the tenant-linked gating logic RootNavigator adds on top of that.
describe('RootNavigator', () => {
  it('shows onboarding when signed in but no tenant is linked yet', async () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'signedIn', accessToken: 'tok1' });
    (fetchTenantSettings as jest.Mock).mockRejectedValue(new ApiError(403, 'not linked'));

    await renderRoot();

    await waitFor(() => expect(screen.getByText('Let’s set up your studio')).toBeTruthy());
  });

  it('shows the tab navigator when signed in with a tenant already linked', async () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'signedIn', accessToken: 'tok1' });
    (fetchTenantSettings as jest.Mock).mockResolvedValue({ business_name: 'Chez Jamal' });

    await renderRoot();

    await waitFor(() => expect(screen.getByText('root-tabs')).toBeTruthy());
  });

  it('shows an error state for a non-403 failure', async () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'signedIn', accessToken: 'tok1' });
    (fetchTenantSettings as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderRoot();

    await waitFor(() => expect(screen.getByText('Could not load your account. Try again.')).toBeTruthy());
  });
});
