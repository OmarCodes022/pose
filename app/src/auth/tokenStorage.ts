import * as SecureStore from 'expo-secure-store';

// Keychain/Keystore-backed storage, never AsyncStorage - tokens are
// secrets (SPEC.md section 8.3).

export interface TokenSet {
  accessToken: string;
  idToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
}

const STORAGE_KEY = 'rdv.auth.tokens';

export async function saveTokens(tokens: TokenSet): Promise<void> {
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(tokens));
}

export async function loadTokens(): Promise<TokenSet | null> {
  const raw = await SecureStore.getItemAsync(STORAGE_KEY);
  return raw ? (JSON.parse(raw) as TokenSet) : null;
}

export async function clearTokens(): Promise<void> {
  await SecureStore.deleteItemAsync(STORAGE_KEY);
}
