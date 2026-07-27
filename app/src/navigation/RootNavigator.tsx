import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ApiError } from '../api/client';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { HoursScreen } from '../screens/HoursScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { OnboardingScreen } from '../screens/OnboardingScreen';
import { ServiceEditScreen } from '../screens/ServiceEditScreen';
import { ServicesScreen } from '../screens/ServicesScreen';
import { SignInScreen } from '../screens/SignInScreen';
import { RootTabNavigator } from './RootTabNavigator';
import type { AuthStackParamList, OnboardingStackParamList } from './types';

// Gates the whole app on auth status: logged out -> the auth stack
// (Welcome + Sign in), logged in -> whether a tenant is linked yet
// (SPEC.md section 15 Phase 4: a brand new Cognito sign-up has none)
// decides Onboarding vs. the tab navigator.

const AuthStack = createNativeStackNavigator<AuthStackParamList>();

function AuthNavigator() {
  return (
    <AuthStack.Navigator screenOptions={{ headerShown: false }}>
      <AuthStack.Screen name="Login" component={LoginScreen} />
      <AuthStack.Screen name="SignIn" component={SignInScreen} />
    </AuthStack.Navigator>
  );
}

// Onboarding gets its own stack so the wizard's Customize buttons can hand
// off to the REAL Services / Hours screens (and the service editor they
// open) - going back pops to the untouched wizard, still on the same step.
const OnbStack = createNativeStackNavigator<OnboardingStackParamList>();

function OnboardingNavigator() {
  return (
    <OnbStack.Navigator screenOptions={{ headerShown: false }}>
      <OnbStack.Screen name="Onboarding" component={OnboardingScreen} />
      <OnbStack.Screen name="Services" component={ServicesScreen} />
      <OnbStack.Screen name="ServiceEdit" component={ServiceEditScreen} />
      <OnbStack.Screen name="Hours" component={HoursScreen} />
    </OnbStack.Navigator>
  );
}

export function RootNavigator() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return status === 'signedIn' ? <SignedInRouter /> : <AuthNavigator />;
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
    return <OnboardingNavigator />;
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
