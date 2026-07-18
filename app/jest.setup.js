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
