import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { fetchTenantExport, requestDataDeletion } from '../api/dataPrivacy';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';

// SPEC.md section 10.5 data and privacy: export everything the
// tenant owns via the OS share sheet, or permanently delete it all.
// Deletion requires typing the exact business name back - the server
// re-verifies this too, this is just the first gate, not the only
// one - and signs the provider out afterward since their tenant no
// longer exists.
export function DataPrivacyScreen() {
  const client = useApiClient();
  const { signOut } = useAuth();
  const { data: settings } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);

  async function handleExport() {
    setIsExporting(true);
    setExportError(false);
    try {
      const data = await fetchTenantExport(client);
      await Share.share({ message: JSON.stringify(data, null, 2) });
    } catch {
      setExportError(true);
    } finally {
      setIsExporting(false);
    }
  }

  async function handleDelete() {
    setIsDeleting(true);
    setDeleteError(false);
    try {
      await requestDataDeletion(client, confirmText);
      await signOut();
    } catch {
      setDeleteError(true);
    } finally {
      setIsDeleting(false);
    }
  }

  const canDelete = settings !== undefined && confirmText === settings.business_name && !isDeleting;

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>Export your data</Text>
      <Text style={styles.description}>
        Get everything stored for your business - settings, customers, conversations, bookings - as one file.
      </Text>
      {exportError && <Text style={styles.error}>Could not export your data. Try again.</Text>}
      <Button title="Export data" onPress={() => void handleExport()} disabled={isExporting} />

      <Text style={styles.sectionTitle}>Danger zone</Text>
      <Text style={styles.description}>
        This permanently deletes your business, customers, conversations, and bookings. This cannot be undone. Type your
        business name to confirm{settings ? `: ${settings.business_name}` : ''}.
      </Text>
      <TextInput
        style={styles.input}
        placeholder="Business name"
        value={confirmText}
        onChangeText={setConfirmText}
        autoCapitalize="none"
      />
      {deleteError && <Text style={styles.error}>Could not delete your data. Try again.</Text>}
      <Button title="Delete everything" onPress={() => void handleDelete()} disabled={!canDelete} color="#FF3B30" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 16,
  },
  description: {
    fontSize: 14,
    color: '#666666',
  },
  input: {
    fontSize: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
});
