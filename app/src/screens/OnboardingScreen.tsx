import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { createTenant } from '../api/onboarding';
import { useApiClient } from '../api/useApiClient';

// SPEC.md section 15 Phase 4: the first thing a brand new sign-up
// sees, since GET /tenant 403s with no tenant linked yet
// (RootNavigator gates on that). Minimal guided fields for first run -
// the full settings surface (confirmation window, personality, etc.)
// lives in TenantSettingsScreen, edited later.
export function OnboardingScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const [businessName, setBusinessName] = useState('');
  const [languagesInput, setLanguagesInput] = useState('fr');
  const [defaultLanguage, setDefaultLanguage] = useState('fr');
  const [timezone, setTimezone] = useState('Europe/Paris');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const languages = languagesInput
    .split(',')
    .map((language) => language.trim())
    .filter(Boolean);

  async function handleCreate() {
    setError(null);
    if (!businessName.trim()) {
      setError('Business name is required.');
      return;
    }
    if (languages.length === 0) {
      setError('At least one language is required.');
      return;
    }
    if (!languages.includes(defaultLanguage.trim())) {
      setError('Default language must be one of the languages above.');
      return;
    }

    setIsSubmitting(true);
    try {
      await createTenant(client, {
        business_name: businessName.trim(),
        languages,
        default_language: defaultLanguage.trim(),
        timezone: timezone.trim(),
      });
      await queryClient.invalidateQueries({ queryKey: ['tenant'] });
    } catch {
      setError('Could not create your account. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Set up your business</Text>

      <Text style={styles.label}>Business name</Text>
      <TextInput style={styles.input} value={businessName} onChangeText={setBusinessName} placeholder="Chez Jamal" />

      <Text style={styles.label}>Languages (comma-separated)</Text>
      <TextInput style={styles.input} value={languagesInput} onChangeText={setLanguagesInput} placeholder="fr, en" autoCapitalize="none" />

      <Text style={styles.label}>Default language</Text>
      <TextInput style={styles.input} value={defaultLanguage} onChangeText={setDefaultLanguage} placeholder="fr" autoCapitalize="none" />

      <Text style={styles.label}>Timezone</Text>
      <TextInput style={styles.input} value={timezone} onChangeText={setTimezone} placeholder="Europe/Paris" autoCapitalize="none" />

      {error && <Text style={styles.error}>{error}</Text>}

      <Button title="Create my account" onPress={() => void handleCreate()} disabled={isSubmitting} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 8,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    color: '#666666',
    marginTop: 8,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 10,
    fontSize: 15,
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
    marginTop: 8,
  },
});
