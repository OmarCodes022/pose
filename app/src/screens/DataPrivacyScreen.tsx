import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, Share, Text, TextInput, View } from 'react-native';
import { fetchTenantExport, requestDataDeletion } from '../api/dataPrivacy';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { FadeSlideIn, PressableScale } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import '../i18n';
import { colors, fonts, radius } from '../theme';

// Data & privacy (isPrivacy): a back header, the EU/RGPD note, and one
// grouped card of rows for retention, export, and deletion - matching the
// reference's default state. "Delete everything" is a red row; tapping it
// reveals the type-to-confirm gate below (the server re-verifies too),
// which keeps our existing safety gate without showing it up-front. Copy
// comes from the i18n resources (design keys plus app_* additions).
//
// BACKEND (Track B3): retention ("Keep conversations for") is display-only
// - the API does not yet configure a purge window, so it is hardcoded to
// "12 months". Export/Delete already call real GDPR endpoints
// (api/dataPrivacy); if those endpoints are not yet deployed the buttons
// surface an inline error rather than fake success.

export function DataPrivacyScreen() {
  const { t } = useTranslation();
  const client = useApiClient();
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
      <ScreenHeader title={t('set_privacy')} />

      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {/* EU / RGPD note */}
        <FadeSlideIn delay={0} style={{ marginHorizontal: 18, marginTop: 18, flexDirection: 'row', gap: 11, paddingVertical: 14, paddingHorizontal: 15, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line }}>
          <View style={{ width: 9, height: 9, borderRadius: radius.round, backgroundColor: colors.blue, marginTop: 4 }} />
          <Text style={{ flex: 1, fontSize: 12.5, color: colors.t2, lineHeight: 18.75, fontFamily: fonts.body }}>{t('privacy_eu')}</Text>
        </FadeSlideIn>

        {/* Retention + export + delete - one grouped card, matching the reference */}
        <FadeSlideIn delay={60} style={{ marginHorizontal: 18, marginTop: 16, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: colors.line }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.bodyMedium, color: colors.tx }}>{t('privacy_retention')}</Text>
            <Text style={{ fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>{t('months12')}</Text>
          </View>
          <PressableScale onPress={() => void handleExport()} disabled={isExporting} style={{ paddingVertical: 14, paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: colors.line }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx }}>{t('privacy_export')}</Text>
          </PressableScale>
          <PressableScale testID="delete-everything-row" onPress={() => setConfirming((v) => !v)} style={{ paddingVertical: 14, paddingHorizontal: 15 }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.danger }}>{t('privacy_delete')}</Text>
          </PressableScale>
        </FadeSlideIn>
        {exportError && <Text style={{ marginHorizontal: 18, marginTop: 8, fontSize: 13, color: colors.danger, fontFamily: fonts.body }}>{t('app_err_export')}</Text>}

        {/* Type-to-confirm gate, revealed only after tapping Delete everything */}
        {confirming && (
          <FadeSlideIn delay={0} style={{ marginHorizontal: 18, marginTop: 14, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: 'rgba(229,143,130,0.32)', padding: 15 }}>
            <Text style={{ fontSize: 12.5, color: colors.t2, lineHeight: 19, fontFamily: fonts.body }}>
              {t('app_delete_warning')}
              {settings ? `: ${settings.business_name}` : ''}.
            </Text>
            <TextInput
              style={{ marginTop: 12, fontSize: 15, fontFamily: fonts.body, color: colors.tx, backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 12 }}
              placeholder={t('biz_name')}
              placeholderTextColor={colors.t3}
              value={confirmText}
              onChangeText={setConfirmText}
              autoCapitalize="none"
            />
            {deleteError && <Text style={{ marginTop: 8, fontSize: 13, color: colors.danger, fontFamily: fonts.body }}>{t('app_err_delete')}</Text>}
            <View style={{ marginTop: 12, opacity: canDelete ? 1 : 0.5 }}>
              <PressableScale
                testID="delete-confirm"
                onPress={() => void handleDelete()}
                disabled={!canDelete}
                style={{ paddingVertical: 12, borderRadius: radius.md, backgroundColor: canDelete ? 'rgba(229,143,130,0.14)' : 'transparent', borderWidth: 1, borderColor: 'rgba(229,143,130,0.32)', alignItems: 'center' }}
              >
                <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: colors.danger }}>{t('app_delete_confirm_cta')}</Text>
              </PressableScale>
            </View>
            <PressableScale onPress={() => { setConfirming(false); setConfirmText(''); setDeleteError(false); }} style={{ marginTop: 10, alignItems: 'center', paddingVertical: 6 }}>
              <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.t3 }}>{t('cancel')}</Text>
            </PressableScale>
          </FadeSlideIn>
        )}
      </ScrollView>
    </View>
  );
}
