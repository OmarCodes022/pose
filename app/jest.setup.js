// jest-expo does not populate expo-constants' manifest from app.json in
// tests (Constants.expoConfig is undefined by default), which breaks
// anything that resolves the app scheme or reads app.json's "extra"
// block (expo-linking's createURL, our own cognitoConfig.ts). Mocked
// here once, globally, layered over the real module so its other
// exports (the ExecutionEnvironment enum, etc.) still work correctly -
// only expoConfig itself is replaced.
jest.mock('expo-constants', () => {
  const actual = jest.requireActual('expo-constants');
  return {
    ...actual,
    __esModule: true,
    default: {
      ...actual.default,
      expoConfig: {
        scheme: 'rdv',
        extra: {
          cognitoDomain: 'test.auth.eu-west-1.amazoncognito.com',
          cognitoClientId: 'test-client-id',
          cognitoRegion: 'eu-west-1',
        },
      },
    },
  };
});

// makeRedirectUri resolves the native linking URI (Constants.linkingUri),
// which is only ever computed inside a real app runtime, never in Jest -
// no amount of expo-constants mocking fixes that. Tests do not exercise
// Expo's own URI computation, only that components using it render, so
// this is mocked to a fixed value rather than chased further.
jest.mock('expo-auth-session', () => {
  const actual = jest.requireActual('expo-auth-session');
  return {
    ...actual,
    makeRedirectUri: jest.fn(() => 'rdv://redirect'),
  };
});

// react-native's Switch renders a platform-specific codegen native
// component (SwitchNativeComponent/AndroidSwitchNativeComponent) that
// has no host view manager registered under Jest, unlike View/Text/
// ScrollView which @react-native/jest-preset mocks generically -
// crashes with "Element type is invalid" on render otherwise. Stood
// in with a Pressable-based equivalent that honors the same
// value/onValueChange contract, since nothing else about Switch needs
// exercising in tests.
jest.mock('react-native/Libraries/Components/Switch/Switch', () => {
  const React = require('react');
  const { Pressable, Text } = require('react-native');
  function MockSwitch({ value, onValueChange, ...props }) {
    return React.createElement(
      Pressable,
      { onPress: () => onValueChange && onValueChange(!value), ...props },
      React.createElement(Text, null, value ? 'On' : 'Off'),
    );
  }
  return { __esModule: true, default: MockSwitch };
});

// expo-audio's native module (ExpoAudio) has no host binding under
// Jest at all - importing it throws before a single test even runs,
// unlike Switch above which at least renders and fails later. Nothing
// in these tests needs real playback, only that useAudioPlayer can be
// called and returns something with play/pause on it.
jest.mock('expo-audio', () => ({
  useAudioPlayer: jest.fn(() => ({ play: jest.fn(), pause: jest.fn() })),
}));

// TanStack Query batches subscriber notifications through a setTimeout
// by default, which can fire after a test's synchronous body has
// already returned control past RNTL's act() wrapper - not a bug in
// app code, just a scheduling mismatch. This is the documented fix
// (both the notify and batch-notify functions made synchronous); it
// reduces but does not fully eliminate an occasional act() warning
// from an internal scheduling fallback this react-query version still
// uses underneath both overrides. All tests still pass correctly
// either way - left as best-effort rather than chased further.
const { notifyManager } = require('@tanstack/react-query');
notifyManager.setNotifyFunction((fn) => fn());
notifyManager.setBatchNotifyFunction((fn) => fn());

// The posé redesign has every screen draw its own header, so screens
// read the notch inset via useSafeAreaInsets(). Outside a real
// SafeAreaProvider (which only exists in the running app) that hook
// throws "No safe area value available". Provide fixed zero insets and
// passthrough provider/view globally so any screen test renders without
// wiring a provider by hand.
// useFonts() loads real .ttf assets, which never resolve under Jest, so
// App would sit forever on its font-gate blank view. Report fonts as
// loaded so the tree renders; the family strings are inert in tests.
jest.mock('expo-font', () => {
  const actual = jest.requireActual('expo-font');
  return { ...actual, useFonts: () => [true, null], isLoaded: () => true, loadAsync: jest.fn(() => Promise.resolve()) };
});

// src/i18n registers the app's i18next instance as the react-i18next
// default (in the real app App.tsx's side-effect import does this).
// Tests render screens directly, so initialize it here for every suite;
// without it useTranslation() would render raw keys instead of English.
require('./src/i18n');

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const frame = { x: 0, y: 0, width: 390, height: 844 };
  const Passthrough = ({ children, ...props }) => React.createElement(View, props, children);
  return {
    __esModule: true,
    SafeAreaProvider: Passthrough,
    SafeAreaView: Passthrough,
    SafeAreaInsetsContext: React.createContext(insets),
    useSafeAreaInsets: () => insets,
    useSafeAreaFrame: () => frame,
    initialWindowMetrics: { insets, frame },
  };
});

