// Initialize i18next (side-effect import) before anything renders, so
// every useTranslation() below resolves the app instance from src/i18n.
import './src/i18n';

import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from './src/auth/AuthContext';
import { LiveUpdates } from './src/components/LiveUpdates';
import { useLocaleSync } from './src/i18n/useLocaleSync';
import { RootNavigator } from './src/navigation/RootNavigator';
import { fontMap } from './src/theme/fonts';
import { colors } from './src/theme';

const queryClient = new QueryClient();

// useLocaleSync watches the tenant query for app_locale changes; it needs
// the QueryClientProvider above it, hence this tiny mount point.
function LocaleSync() {
  useLocaleSync();
  return null;
}

// Dark navigation theme so the container background matches the posé
// canvas (--bg) instead of flashing white between screens.
const navTheme = {
  ...DefaultTheme,
  dark: true,
  colors: {
    ...DefaultTheme.colors,
    background: colors.bg,
    card: colors.s0,
    text: colors.tx,
    border: colors.line,
    primary: colors.sage,
  },
};

export default function App() {
  const [fontsLoaded] = useFonts(fontMap);

  // Hold the whole app on the canvas colour until the design's fonts are
  // ready, so nothing renders in a fallback face and reflows on load.
  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <LocaleSync />
        <AuthProvider>
          <LiveUpdates />
          <NavigationContainer theme={navTheme}>
            <RootNavigator />
            <StatusBar style="light" />
          </NavigationContainer>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
