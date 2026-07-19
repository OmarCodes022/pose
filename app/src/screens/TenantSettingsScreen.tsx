import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Button, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';

// SPEC.md section 10.5: languages whitelist + default, confirmation
// window, approval timeout + behavior, overbook ratio, quiet hours,
// and the guided AI personality fields.
export function TenantSettingsScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['tenant'];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchTenantSettings(client),
  });

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (isError || !data) {
    return (
      <View style={styles.center}>
        <Text>Could not load settings.</Text>
      </View>
    );
  }

  return (
    <TenantForm
      settings={data}
      client={client}
      onSaved={() => void queryClient.invalidateQueries({ queryKey })}
    />
  );
}

function TenantForm({
  settings,
  client,
  onSaved,
}: {
  settings: TenantSettings;
  client: ReturnType<typeof useApiClient>;
  onSaved: () => void;
}) {
  const [languagesText, setLanguagesText] = useState(settings.languages.join(', '));
  const [defaultLanguage, setDefaultLanguage] = useState(settings.default_language);
  const [confirmationWindowMin, setConfirmationWindowMin] = useState(String(settings.confirmation_window_min));
  const [approvalTimeoutMin, setApprovalTimeoutMin] = useState(String(settings.approval_timeout_min));
  const [approvalTimeoutBehavior, setApprovalTimeoutBehavior] = useState(settings.approval_timeout_behavior);
  const [overbookRatio, setOverbookRatio] = useState(String(settings.overbook_ratio));
  const [quietHoursStart, setQuietHoursStart] = useState(settings.quiet_hours?.start ?? '');
  const [quietHoursEnd, setQuietHoursEnd] = useState(settings.quiet_hours?.end ?? '');
  const [aiTone, setAiTone] = useState(settings.ai_personality?.tone ?? '');
  const [aiTutoiement, setAiTutoiement] = useState(settings.ai_personality?.tutoiement ?? false);
  const [aiLength, setAiLength] = useState(settings.ai_personality?.length ?? '');
  const [aiEmoji, setAiEmoji] = useState(settings.ai_personality?.emoji ?? false);
  const [aiGloballyPaused, setAiGloballyPaused] = useState(settings.ai_globally_paused);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);

  async function handleSave() {
    setIsSubmitting(true);
    setHasError(false);
    try {
      await updateTenantSettings(client, {
        languages: languagesText
          .split(',')
          .map((lang) => lang.trim())
          .filter(Boolean),
        default_language: defaultLanguage.trim(),
        confirmation_window_min: Number(confirmationWindowMin),
        approval_timeout_min: Number(approvalTimeoutMin),
        approval_timeout_behavior: approvalTimeoutBehavior,
        overbook_ratio: Number(overbookRatio),
        quiet_hours: quietHoursStart && quietHoursEnd ? { start: quietHoursStart, end: quietHoursEnd } : null,
        ai_personality: { tone: aiTone, tutoiement: aiTutoiement, length: aiLength, emoji: aiEmoji },
        ai_globally_paused: aiGloballyPaused,
      });
      onSaved();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.sectionTitle}>AI kill switch</Text>
      <View style={styles.switchRow}>
        <Text style={styles.label}>Pause AI for every conversation</Text>
        <Switch testID="ai-kill-switch" value={aiGloballyPaused} onValueChange={setAiGloballyPaused} />
      </View>

      <Text style={styles.sectionTitle}>Languages</Text>
      <Text style={styles.label}>Whitelist (comma-separated)</Text>
      <TextInput style={styles.input} value={languagesText} onChangeText={setLanguagesText} placeholder="fr, en, es" />
      <Text style={styles.label}>Default language</Text>
      <TextInput style={styles.input} value={defaultLanguage} onChangeText={setDefaultLanguage} placeholder="fr" />

      <Text style={styles.sectionTitle}>Booking behavior</Text>
      <Text style={styles.label}>Confirmation window (minutes)</Text>
      <TextInput style={styles.input} value={confirmationWindowMin} onChangeText={setConfirmationWindowMin} keyboardType="number-pad" />
      <Text style={styles.label}>Approval timeout (minutes)</Text>
      <TextInput style={styles.input} value={approvalTimeoutMin} onChangeText={setApprovalTimeoutMin} keyboardType="number-pad" />
      <Text style={styles.label}>Approval timeout behavior</Text>
      <View style={styles.toggleRow}>
        <Button title="Hold" onPress={() => setApprovalTimeoutBehavior('hold')} disabled={approvalTimeoutBehavior === 'hold'} />
        <Button
          title="Auto-approve"
          onPress={() => setApprovalTimeoutBehavior('auto_approve')}
          disabled={approvalTimeoutBehavior === 'auto_approve'}
        />
      </View>
      <Text style={styles.label}>Overbook ratio</Text>
      <TextInput style={styles.input} value={overbookRatio} onChangeText={setOverbookRatio} keyboardType="number-pad" />

      <Text style={styles.sectionTitle}>Quiet hours</Text>
      <View style={styles.rangeRow}>
        <TextInput style={styles.timeInput} placeholder="22:00" value={quietHoursStart} onChangeText={setQuietHoursStart} />
        <TextInput style={styles.timeInput} placeholder="08:00" value={quietHoursEnd} onChangeText={setQuietHoursEnd} />
      </View>

      <Text style={styles.sectionTitle}>AI personality</Text>
      <Text style={styles.label}>Tone</Text>
      <TextInput style={styles.input} value={aiTone} onChangeText={setAiTone} placeholder="friendly" />
      <View style={styles.switchRow}>
        <Text style={styles.label}>Tutoiement</Text>
        <Switch value={aiTutoiement} onValueChange={setAiTutoiement} />
      </View>
      <Text style={styles.label}>Message length</Text>
      <TextInput style={styles.input} value={aiLength} onChangeText={setAiLength} placeholder="short" />
      <View style={styles.switchRow}>
        <Text style={styles.label}>Emoji</Text>
        <Switch value={aiEmoji} onValueChange={setAiEmoji} />
      </View>

      {hasError && <Text style={styles.error}>Could not save settings. Try again.</Text>}
      <Button title="Save settings" onPress={() => void handleSave()} disabled={isSubmitting} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 8,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
  },
  label: {
    fontSize: 13,
    color: '#666666',
  },
  input: {
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 8,
  },
  rangeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  timeInput: {
    fontSize: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
    width: 90,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
});
