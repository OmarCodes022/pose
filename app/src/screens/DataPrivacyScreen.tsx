import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ScrollView, Share, Text, TextInput, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchTenantExport, requestDataDeletion } from '../api/dataPrivacy';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { FadeSlideIn, PressableScale } from '../components/anim';
import { colors, fonts, radius } from '../theme';

// Data & privacy (isPrivacy): a back header, the EU/RGPD note, and one
// grouped card of rows for retention, export, and deletion - matching the
// reference's default state. "Delete everything" is a red row; tapping it
// reveals the type-to-confirm gate below (the server re-verifies too),
// which keeps our existing safety gate without showing it up-front.
//
// BACKEND (Track B3): retention ("Keep conversations for") is display-only
// - the API does not yet configure a purge window, so it is hardcoded to
// "12 months". Export/Delete already call real GDPR endpoints
// (api/dataPrivacy); if those endpoints are not yet deployed the buttons
// surface an inline error rather than fake success.

const L = {
  set_privacy: 'Data & privacy',
  privacy_eu: 'Stored & processed in the EU (RGPD).',
  privacy_retention: 'Keep conversations for',
  months12: '12 months',
  privacy_export: 'Export my data',
  privacy_delete: 'Delete everything',
  delete_confirm: 'Delete everything permanently',
  cancel: 'Cancel',
} as const;

export function DataPrivacyScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { signOut } = useAuth();
  const { data: settings } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [confirming, setConfirming] = useState(false);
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
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      {/* Back header */}
      <View style={{ paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        <PressableScale onPress={() => navigation.goBack()} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 27, color: colors.sage, lineHeight: 30 }}>{Platform.OS === 'android' ? '←' : '‹'}</Text>
        </PressableScale>
        <Text style={{ fontSize: 17, fontFamily: fonts.bodyBold, color: colors.tx }}>{L.set_privacy}</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {/* EU / RGPD note */}
        <FadeSlideIn delay={0} style={{ marginHorizontal: 18, marginTop: 18, flexDirection: 'row', gap: 11, paddingVertical: 14, paddingHorizontal: 15, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}>
          <View style={{ width: 9, height: 9, borderRadius: radius.round, backgroundColor: colors.blue, marginTop: 4 }} />
          <Text style={{ flex: 1, fontSize: 12.5, color: colors.t2, lineHeight: 19, fontFamily: fonts.body }}>{L.privacy_eu}</Text>
        </FadeSlideIn>

        {/* Retention + export + delete - one grouped card, matching the reference */}
        <FadeSlideIn delay={60} style={{ marginHorizontal: 18, marginTop: 16, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: colors.line }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.bodyMedium, color: colors.tx }}>{L.privacy_retention}</Text>
            <Text style={{ fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>{L.months12}</Text>
          </View>
          <PressableScale onPress={() => void handleExport()} disabled={isExporting} style={{ paddingVertical: 14, paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: colors.line }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx }}>{L.privacy_export}</Text>
          </PressableScale>
          <PressableScale testID="delete-everything-row" onPress={() => setConfirming((v) => !v)} style={{ paddingVertical: 14, paddingHorizontal: 15 }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.danger }}>{L.privacy_delete}</Text>
          </PressableScale>
        </FadeSlideIn>
        {exportError && <Text style={{ marginHorizontal: 18, marginTop: 8, fontSize: 13, color: colors.danger, fontFamily: fonts.body }}>Could not export your data. Try again.</Text>}

        {/* Type-to-confirm gate, revealed only after tapping Delete everything */}
        {confirming && (
          <FadeSlideIn delay={0} style={{ marginHorizontal: 18, marginTop: 14, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: 'rgba(229,143,130,0.32)', padding: 15 }}>
            <Text style={{ fontSize: 12.5, color: colors.t2, lineHeight: 19, fontFamily: fonts.body }}>
              This permanently deletes your business, customers, conversations, and bookings. This cannot be undone. Type your business name to confirm
              {settings ? `: ${settings.business_name}` : ''}.
            </Text>
            <TextInput
              style={{ marginTop: 12, fontSize: 15, fontFamily: fonts.body, color: colors.tx, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 12 }}
              placeholder="Business name"
              placeholderTextColor={colors.t3}
              value={confirmText}
              onChangeText={setConfirmText}
              autoCapitalize="none"
            />
            {deleteError && <Text style={{ marginTop: 8, fontSize: 13, color: colors.danger, fontFamily: fonts.body }}>Could not delete your data. Try again.</Text>}
            <View style={{ marginTop: 12, opacity: canDelete ? 1 : 0.5 }}>
              <PressableScale
                testID="delete-confirm"
                onPress={() => void handleDelete()}
                disabled={!canDelete}
                style={{ paddingVertical: 12, borderRadius: radius.md, backgroundColor: canDelete ? 'rgba(229,143,130,0.14)' : 'transparent', borderWidth: 1, borderColor: 'rgba(229,143,130,0.32)', alignItems: 'center' }}
              >
                <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: colors.danger }}>{L.delete_confirm}</Text>
              </PressableScale>
            </View>
            <PressableScale onPress={() => { setConfirming(false); setConfirmText(''); setDeleteError(false); }} style={{ marginTop: 10, alignItems: 'center', paddingVertical: 6 }}>
              <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.t3 }}>{L.cancel}</Text>
            </PressableScale>
          </FadeSlideIn>
        )}
      </ScrollView>
    </View>
  );
}
