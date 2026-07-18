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

