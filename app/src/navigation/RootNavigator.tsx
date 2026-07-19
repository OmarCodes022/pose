import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ApiError } from '../api/client';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { LoginScreen } from '../screens/LoginScreen';
import { OnboardingScreen } from '../screens/OnboardingScreen';
import { RootTabNavigator } from './RootTabNavigator';

// Gates the whole app on auth status: logged out -> Login screen,
// logged in -> whether a tenant is linked yet (SPEC.md section 15
// Phase 4: a brand new Cognito sign-up has none) decides Onboarding
// vs. the tab navigator.
export function RootNavigator() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return status === 'signedIn' ? <SignedInRouter /> : <LoginScreen />;
}

function SignedInRouter() {
  const client = useApiClient();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['tenant'],
    queryFn: () => fetchTenantSettings(client),
    retry: false,
  });

  if (isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (isError && error instanceof ApiError && error.status === 403) {
    return <OnboardingScreen />;
  }

  if (isError || !data) {
    return (
      <View style={styles.loading}>
        <Text>Could not load your account. Try again.</Text>
      </View>
    );
  }

  return <RootTabNavigator />;
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
