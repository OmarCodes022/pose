import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings, type TenantSettingsUpdate } from '../../api/tenant';
import { useApiClient } from '../../api/useApiClient';
import { PressableScale } from '../../components/anim';
import { colors, fonts, radius } from '../../theme';
import { useOnboardingCopy } from './copy';
import { BackSkipRow, FieldLabel, fieldInput, PrimaryButton, StepIntro } from './shared';

// Step 4 - Address & access: the two inputs plus the Private/Public radio
// cards (the same safety choice the Address settings screen exposes,
// writing tenant.address_visibility). Continue persists whatever was
// entered; Skip leaves the tenant defaults untouched.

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

  const [address, setAddress] = useState('');
  const [access, setAccess] = useState('');
  const [edited, setEdited] = useState({ address: false, access: false });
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
    if (!edited.address) setAddress(data.business_address ?? '');
    if (!edited.access) setAccess(data.access_info ?? '');
  }

  const effectiveVisibility: Visibility = visibility ?? data?.address_visibility ?? 'private';

  async function handleContinue() {
    const update: TenantSettingsUpdate = {};
    if (address.trim() !== (data?.business_address ?? '')) update.business_address = address.trim() || null;
    if (access.trim() !== (data?.access_info ?? '')) update.access_info = access.trim() || null;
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
            <FieldLabel>{L.addr_studio}</FieldLabel>
            <TextInput
              style={{ ...fieldInput, paddingVertical: 12, fontSize: 14 }}
              value={address}
              onChangeText={(t) => {
                setEdited((e) => (e.address ? e : { ...e, address: true }));
                setAddress(t);
              }}
              placeholder="12 rue des Lilas, 75011 Paris"
              placeholderTextColor={colors.t3}
              accessibilityLabel={L.addr_studio}
            />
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
