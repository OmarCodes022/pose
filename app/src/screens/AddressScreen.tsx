import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings, type TenantSettingsUpdate } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { FadeSlideIn, PressableScale } from '../components/anim';
import { TeardropDot } from '../components/Glyphs';
import { ScreenHeader } from '../components/ScreenHeader';
import '../i18n';
import { colors, em, fonts, label, radius, text } from '../theme';
import { addressLine, zoneFrom } from '../utils/address';

// Address & access (isAddress), rebuilt for the structured address
// (ADDRESS_CHANGE.md section 2): street full width, city (flex 1.7) +
// postcode (flex 1, mono) side by side, access notes full width - plus the
// derived preview card (section 4: addrLine() body, the sage zone badge
// from zoneFrom(), an incomplete-address footer when street or city is
// blank) and the design's two radio cards deciding who can get the
// address. Both write the single tenant flag address_visibility: 'private'
// (sent only after a client confirms) or 'public' (the AI shares it on
// request). While street or city is missing the screen opens with the
// blocked-AI danger card naming the gap. Copy comes from the i18n resources
// (design set_addr / addr_* / onb_addr_* keys).

type Visibility = 'private' | 'public';
type AddrField = 'addr_street' | 'addr_city' | 'addr_zip' | 'addr_access_txt';

export function AddressScreen() {
  const { t } = useTranslation();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [zip, setZip] = useState('');
  const [access, setAccess] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('private');
  // Sync the editable fields from freshly-fetched tenant data during render
  // (the React-recommended pattern) rather than a setState-in-effect. Crucial
  // subtlety: a tenant refetch - this screen's own per-field save invalidation,
  // another screen, or window focus - changes `data`'s identity while the
  // provider may still be typing an as-yet-unsaved field. Adopt the new server
  // value for a field ONLY when its on-screen value still equals what we last
  // synced from the server (i.e. it carries no unsaved edit), so a refetch can
  // never wipe a field mid-entry (the "address keeps disappearing" bug).
  const [syncedData, setSyncedData] = useState(data);
  if (data !== syncedData) {
    if (street === (syncedData?.addr_street ?? '')) setStreet(data?.addr_street ?? '');
    if (city === (syncedData?.addr_city ?? '')) setCity(data?.addr_city ?? '');
    if (zip === (syncedData?.addr_zip ?? '')) setZip(data?.addr_zip ?? '');
    if (access === (syncedData?.addr_access_txt ?? '')) setAccess(data?.addr_access_txt ?? '');
    if (visibility === (syncedData?.address_visibility ?? 'private')) setVisibility(data?.address_visibility ?? 'private');
    setSyncedData(data);
  }

  async function save(update: TenantSettingsUpdate) {
    await updateTenantSettings(client, update);
    void queryClient.invalidateQueries({ queryKey: ['tenant'] });
  }

  // Optimistic per-field save: the typed value is already on screen (a
  // controlled input), so there is nothing to flip forward - just write the
  // one field and roll the text back to the last-known-saved value if the
  // PATCH fails.
  function saveField(field: AddrField, value: string, previous: string, setValue: (v: string) => void) {
    if (value === previous) return;
    save({ [field]: value.trim() || null }).catch(() => setValue(previous));
  }

  // Optimistic radio: flip locally, write the one flag, roll back on error.
  function pickVisibility(next: Visibility) {
    if (next === visibility) return;
    const previous = visibility;
    setVisibility(next);
    save({ address_visibility: next }).catch(() => setVisibility(previous));
  }

  // The real AI gate (useAiBlocked's rule): street AND city both non-blank.
  // Driven by the last-synced server data, not the live fields, so the
  // banner only ever reports the address actually on file.
  const noAddress = data !== undefined && (!data.addr_street?.trim() || !data.addr_city?.trim());

  // The derived preview reflects what is on screen right now (live fields),
  // so it updates as the provider types - before any field is saved.
  const derivedLine = addressLine(street, zip, city);
  const zone = zoneFrom(zip, city);
  const hasZone = !!zone;
  const hasAccess = !!access.trim();
  const incomplete = !street.trim() || !city.trim();

  const fieldStyle = {
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: radius.input,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: text.bubble,
    color: colors.tx,
    fontFamily: fonts.body,
  } as const;
  const fieldLabel = [label, { marginBottom: 6 }];

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScreenHeader title={t('set_addr')} />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
        {/* The design's blocked-AI empty state (prototype noAddress card). */}
        {noAddress && (
          <FadeSlideIn
            delay={0}
            style={{
              marginTop: 16,
              marginHorizontal: 18,
              padding: 15,
              borderRadius: radius.card,
              backgroundColor: 'rgba(229,143,130,0.1)',
              borderWidth: 1,
              borderColor: 'rgba(229,143,130,0.3)',
            }}
          >
            <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: colors.danger }}>{t('addr_empty_title')}</Text>
            <Text style={{ fontSize: 12.5, color: colors.t2, lineHeight: 18.75, marginTop: 5, fontFamily: fonts.body }}>
              {t('ai_blocked_why')}
            </Text>
          </FadeSlideIn>
        )}
        <View style={{ padding: 18, paddingTop: 16, gap: 16 }}>
          <FadeSlideIn delay={40} style={{ gap: 12 }}>
            <View>
              <Text style={fieldLabel}>{t('addr_street')}</Text>
              <TextInput
                style={fieldStyle}
                value={street}
                onChangeText={setStreet}
                onEndEditing={() => saveField('addr_street', street, data?.addr_street ?? '', setStreet)}
                placeholder="12 rue des Lilas"
                placeholderTextColor={colors.t3}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1.7, minWidth: 0 }}>
                <Text style={fieldLabel}>{t('addr_city')}</Text>
                <TextInput
                  style={fieldStyle}
                  value={city}
                  onChangeText={setCity}
                  onEndEditing={() => saveField('addr_city', city, data?.addr_city ?? '', setCity)}
                  placeholder="Paris"
                  placeholderTextColor={colors.t3}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={fieldLabel}>{t('addr_zip')}</Text>
                <TextInput
                  style={[fieldStyle, { fontFamily: fonts.mono }]}
                  value={zip}
                  onChangeText={setZip}
                  onEndEditing={() => saveField('addr_zip', zip, data?.addr_zip ?? '', setZip)}
                  placeholder="75011"
                  placeholderTextColor={colors.t3}
                  keyboardType="number-pad"
                />
              </View>
            </View>
            <View>
              <Text style={fieldLabel}>{t('addr_access')}</Text>
              <TextInput
                style={fieldStyle}
                value={access}
                onChangeText={setAccess}
                onEndEditing={() => saveField('addr_access_txt', access, data?.addr_access_txt ?? '', setAccess)}
                placeholder={t('app_access_ph')}
                placeholderTextColor={colors.t3}
              />
            </View>
          </FadeSlideIn>

          <FadeSlideIn
            delay={70}
            style={{ borderRadius: radius.card, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                paddingVertical: 9,
                paddingHorizontal: 13,
                backgroundColor: colors.s2,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
              }}
            >
              <Text
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: 10.5,
                  fontFamily: fonts.bodyBold,
                  letterSpacing: em(10.5, 0.08),
                  textTransform: 'uppercase',
                  color: colors.t3,
                }}
              >
                {t('addr_derived')}
              </Text>
              {hasZone && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                  <TeardropDot size={7} color={colors.sage} />
                  <Text style={{ fontSize: 11.5, fontFamily: fonts.bodyBold, color: colors.sage }}>{zone}</Text>
                </View>
              )}
            </View>
            <View style={{ paddingTop: 12, paddingHorizontal: 13, paddingBottom: 13 }}>
              <Text style={{ fontSize: 14.5, fontFamily: fonts.bodySemibold, lineHeight: 14.5 * 1.45, color: colors.tx }}>
                {derivedLine || '—'}
              </Text>
              {hasAccess && (
                <Text style={{ fontSize: 12.5, color: colors.t3, marginTop: 4, lineHeight: 12.5 * 1.4, fontFamily: fonts.body }}>
                  {access}
                </Text>
              )}
            </View>
            {incomplete && (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingVertical: 10,
                  paddingHorizontal: 13,
                  backgroundColor: 'rgba(229,143,130,0.1)',
                  borderTopWidth: 1,
                  borderTopColor: 'rgba(229,143,130,0.25)',
                }}
              >
                <View style={{ width: 7, height: 7, borderRadius: radius.round, backgroundColor: colors.danger }} />
                <Text style={{ flex: 1, fontSize: 12, fontFamily: fonts.bodySemibold, color: colors.danger, lineHeight: 16.8 }}>
                  {t('addr_incomplete')}
                </Text>
              </View>
            )}
          </FadeSlideIn>

          <FadeSlideIn delay={100}>
            <Text style={[label, { marginBottom: 9 }]}>{t('onb_addr_mode')}</Text>
            <View style={{ gap: 9 }}>
              <RadioCard
                testID="addr-mode-private"
                selected={visibility === 'private'}
                title={t('onb_addr_priv')}
                desc={t('onb_addr_priv_d')}
                onPress={() => pickVisibility('private')}
              />
              <RadioCard
                testID="addr-mode-public"
                selected={visibility === 'public'}
                title={t('onb_addr_pub')}
                desc={t('onb_addr_pub_d')}
                onPress={() => pickVisibility('public')}
              />
            </View>
          </FadeSlideIn>
        </View>
      </ScrollView>
    </View>
  );
}

// One of the design's address-mode radio cards (prototype onbAddrPriv/Pub):
// a 20px radio ring + 9px dot, a bold title and a t3 description, on a
// sage-tinted card when selected.
function RadioCard({
  testID,
  selected,
  title,
  desc,
  onPress,
}: {
  testID: string;
  selected: boolean;
  title: string;
  desc: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        gap: 12,
        padding: 14,
        borderRadius: radius.card,
        backgroundColor: selected ? colors.sageDim : colors.s1,
        borderWidth: 1,
        borderColor: selected ? 'rgba(168,198,160,0.42)' : colors.line,
      }}
    >
      <View
        style={{
          width: 20,
          height: 20,
          marginTop: 1,
          borderRadius: radius.round,
          borderWidth: 2,
          borderColor: selected ? colors.sage : colors.line2,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View style={{ width: 9, height: 9, borderRadius: radius.round, backgroundColor: selected ? colors.sage : 'transparent' }} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: text.bubble, fontFamily: fonts.bodyBold, color: selected ? colors.sage : colors.tx }}>{title}</Text>
        <Text style={{ fontSize: 12.5, color: colors.t3, lineHeight: 18.125, marginTop: 3, fontFamily: fonts.body }}>{desc}</Text>
      </View>
    </PressableScale>
  );
}
