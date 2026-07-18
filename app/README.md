# app/

React Native + Expo mobile app (SPEC.md §10): inbox, conversation view with takeover and approval cards, customer CRM, calendar, settings. Provider-facing - the whole user experience, so quality bar here is "build it right the first time," not "ship a placeholder."

## Stack

- Expo (TypeScript), React Navigation (bottom tabs + nested stacks, not Expo Router - explicit navigation config over file-based routing)
- Plain React Native `StyleSheet` (no utility-CSS library)
- TanStack Query for server state against `services/api`
- Auth: Cognito Hosted UI via `expo-auth-session` (authorization code + PKCE), tokens in `expo-secure-store`, not a hand-rolled password form or `AsyncStorage`
- Jest + `jest-expo` + `@testing-library/react-native` for tests, ESLint (`eslint-config-expo`) for linting

## Structure

```
src/
  screens/      # one file per screen
  navigation/    # tab + stack navigator wiring
  api/           # typed fetch client against services/api
  auth/          # AuthContext, token storage/refresh
  components/    # shared UI pieces
```

## Commands

```
npm start          # expo dev server
npm test           # jest
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
```

## Known npm audit finding

`npm audit` reports a moderate `uuid` vulnerability nested deep inside Expo's own CLI/config-plugins tooling (build-time only, not shipped in the app bundle). The only fix available downgrades Expo by 11 major versions, which is a materially worse outcome - left as-is pending an upstream fix.
