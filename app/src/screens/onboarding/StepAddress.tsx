import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings, type TenantSettingsUpdate } from '../../api/tenant';
import { useApiClient } from '../../api/useApiClient';
import { PressableScale } from '../../components/anim';
import { TeardropDot } from '../../components/Glyphs';
import { colors, fonts, radius } from '../../theme';
import { zoneFrom } from '../../utils/address';
import { useOnboardingCopy } from './copy';
import { BackSkipRow, FieldLabel, fieldInput, PrimaryButton, StepIntro } from './shared';

// Step 4 - Address & access: the same four structured fields as the
// Address settings screen (ADDRESS_CHANGE.md section 2 - street full
// width, city + postcode side by side, access notes full width), plus just
// the sage zone chip from zoneFrom() (no full derived-preview card - that
// is Settings-only per section 4), then the Private/Public radio cards
// (the same safety choice the Address settings screen exposes, writing
// tenant.address_visibility). Continue persists whatever was entered; Skip
// leaves the tenant defaults untouched.

type Visibility = 'private' | 'public';

function RadioCard({ title, desc, selected, onPress }: { title: string; desc: string; selected: boolean; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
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
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 14.5, color: selected ? colors.sage : colors.tx }}>{title}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.t3, lineHeight: 12.5 * 1.45, marginTop: 3 }}>{desc}</Text>
      </View>
    </PressableScale>
  );
}

export function StepAddress({ onNext, onBack, onSkip }: { onNext: () => void; onBack: () => void; onSkip: () => void }) {
  const L = useOnboardingCopy();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [zip, setZip] = useState('');
  const [access, setAccess] = useState('');
  const [edited, setEdited] = useState({ street: false, city: false, zip: false, access: false });
  const [visibility, setVisibility] = useState<Visibility | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Seed from the loaded tenant once (render-phase adjust, the app's
  // established pattern) so re-visiting the step shows saved values.
  // A field the user already typed in is never overwritten: the query can
  // resolve after typing starts, and the seed must not eat that input.
  const [seeded, setSeeded] = useState(false);
  if (!seeded && data) {
    setSeeded(true);
    if (!edited.street) setStreet(data.addr_street ?? '');
    if (!edited.city) setCity(data.addr_city ?? '');
    if (!edited.zip) setZip(data.addr_zip ?? '');
    if (!edited.access) setAccess(data.addr_access_txt ?? '');
  }

  const effectiveVisibility: Visibility = visibility ?? data?.address_visibility ?? 'private';
  const zone = zoneFrom(zip, city);

  async function handleContinue() {
    const update: TenantSettingsUpdate = {};
    if (street.trim() !== (data?.addr_street ?? '')) update.addr_street = street.trim() || null;
    if (city.trim() !== (data?.addr_city ?? '')) update.addr_city = city.trim() || null;
    if (zip.trim() !== (data?.addr_zip ?? '')) update.addr_zip = zip.trim() || null;
    if (access.trim() !== (data?.addr_access_txt ?? '')) update.addr_access_txt = access.trim() || null;
    if (visibility !== null && visibility !== data?.address_visibility) update.address_visibility = visibility;

    if (Object.keys(update).length === 0) {
      onNext();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateTenantSettings(client, update);
      void queryClient.invalidateQueries({ queryKey: ['tenant'] });
      onNext();
    } catch {
      setError(L.save_address_error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <View style={{ flex: 1, paddingTop: 20 }}>
        <StepIntro kicker={L.addr_kicker} title={L.addr_title} why={L.addr_why} />

        <View style={{ marginTop: 18, gap: 14 }}>
          <View>
            <FieldLabel>{L.addr_street}</FieldLabel>
            <TextInput
              style={{ ...fieldInput, paddingVertical: 12, fontSize: 14 }}
              value={street}
              onChangeText={(t) => {
                setEdited((e) => (e.street ? e : { ...e, street: true }));
                setStreet(t);
              }}
              placeholder="12 rue des Lilas"
              placeholderTextColor={colors.t3}
              accessibilityLabel={L.addr_street}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1.7, minWidth: 0 }}>
              <FieldLabel>{L.addr_city}</FieldLabel>
              <TextInput
                style={{ ...fieldInput, paddingVertical: 12, fontSize: 14 }}
                value={city}
                onChangeText={(t) => {
                  setEdited((e) => (e.city ? e : { ...e, city: true }));
                  setCity(t);
                }}
                placeholder="Paris"
                placeholderTextColor={colors.t3}
                accessibilityLabel={L.addr_city}
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <FieldLabel>{L.addr_zip}</FieldLabel>
              <TextInput
                style={{ ...fieldInput, paddingVertical: 12, fontSize: 14, fontFamily: fonts.mono }}
                value={zip}
                onChangeText={(t) => {
                  setEdited((e) => (e.zip ? e : { ...e, zip: true }));
                  setZip(t);
                }}
                placeholder="75011"
                placeholderTextColor={colors.t3}
                keyboardType="number-pad"
                accessibilityLabel={L.addr_zip}
              />
            </View>
          </View>
          <View>
            <FieldLabel>{L.addr_access}</FieldLabel>
            <TextInput
              style={{ ...fieldInput, paddingVertical: 12, fontSize: 14 }}
              value={access}
              onChangeText={(t) => {
                setEdited((e) => (e.access ? e : { ...e, access: true }));
                setAccess(t);
              }}
              placeholder="Digicode 24B12 · 3e étage"
              placeholderTextColor={colors.t3}
              accessibilityLabel={L.addr_access}
            />
          </View>
          {!!zone && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingVertical: 10,
                paddingHorizontal: 13,
                borderRadius: radius.input,
                backgroundColor: colors.sageDim,
                borderWidth: 1,
                borderColor: 'rgba(168,198,160,0.3)',
              }}
            >
              <TeardropDot size={8} color={colors.sage} />
              <Text style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontFamily: fonts.bodySemibold, color: colors.sage, lineHeight: 12.5 * 1.4 }}>
                {zone}
              </Text>
              <Text
                style={{
                  flexShrink: 0,
                  fontSize: 10,
                  fontFamily: fonts.bodyBold,
                  letterSpacing: 0.6,
                  textTransform: 'uppercase',
                  color: colors.sage,
                  opacity: 0.7,
                }}
              >
                {L.addr_zone}
              </Text>
            </View>
          )}
        </View>

        <View style={{ marginTop: 18, marginBottom: 9 }}>
          <FieldLabel gap={0}>{L.addr_mode}</FieldLabel>
        </View>
        <View style={{ gap: 9 }}>
          <RadioCard title={L.addr_priv} desc={L.addr_priv_d} selected={effectiveVisibility === 'private'} onPress={() => setVisibility('private')} />
          <RadioCard title={L.addr_pub} desc={L.addr_pub_d} selected={effectiveVisibility === 'public'} onPress={() => setVisibility('public')} />
        </View>

        {error && <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.danger, marginTop: 14 }}>{error}</Text>}
      </View>

      <PrimaryButton label={L.continue} onPress={() => void handleContinue()} busy={busy} />
      <BackSkipRow onBack={onBack} onSkip={onSkip} />
    </>
  );
}
