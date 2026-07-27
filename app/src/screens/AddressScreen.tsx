import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { FadeSlideIn, PressableScale } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import { colors, fonts, label, radius, text } from '../theme';

// Address & access (isAddress): the studio address, arrival notes, and the
// design's two radio cards - the same pair as onboarding step 4 - deciding
// who can get the address. Both write the single tenant flag
// address_visibility: 'private' (sent only after a client confirms) or
// 'public' (the AI shares it on request). While the address is missing the
// screen opens with the blocked-AI danger card naming the gap.
const L = {
  title: 'Address & access',
  addr_studio: 'Studio address',
  addr_access: 'Access notes',
  addr_empty_title: 'No address yet',
  ai_blocked_why:
    'Your AI needs at least one service and your address before it can reply. Without them it would quote prices it does not have, or send clients nowhere.',
  onb_addr_mode: 'Who can get your address',
  onb_addr_priv: 'Private · after confirmation',
  onb_addr_priv_d: 'Hidden until a client confirms (~30 min before). No-shows never receive it. Recommended if you work from home.',
  onb_addr_pub: 'Public · AI shares on request',
  onb_addr_pub_d: 'The AI gives it to anyone who asks. Best for a shop or studio with a public storefront.',
} as const;

type Visibility = 'private' | 'public';

export function AddressScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  const [address, setAddress] = useState('');
  const [access, setAccess] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('private');
  // Sync the editable fields from freshly-fetched tenant data during render
  // (the React-recommended pattern) rather than a setState-in-effect: when
  // the query resolves or is invalidated after a save, `data` changes
  // identity and we adopt the server values.
  const [syncedData, setSyncedData] = useState(data);
  if (data !== syncedData) {
    setSyncedData(data);
    setAddress(data?.business_address ?? '');
    setAccess(data?.access_info ?? '');
    setVisibility(data?.address_visibility ?? 'private');
  }

  async function save(update: Parameters<typeof updateTenantSettings>[1]) {
    await updateTenantSettings(client, update);
    void queryClient.invalidateQueries({ queryKey: ['tenant'] });
  }

  // Optimistic radio: flip locally, write the one flag, roll back on error.
  function pickVisibility(next: Visibility) {
    if (next === visibility) return;
    const previous = visibility;
    setVisibility(next);
    save({ address_visibility: next }).catch(() => setVisibility(previous));
  }

  const noAddress = data !== undefined && !data.business_address?.trim();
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

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScreenHeader title={L.title} />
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
            <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: colors.danger }}>{L.addr_empty_title}</Text>
            <Text style={{ fontSize: 12.5, color: colors.t2, lineHeight: 18.75, marginTop: 5, fontFamily: fonts.body }}>
              {L.ai_blocked_why}
            </Text>
          </FadeSlideIn>
        )}
        <View style={{ padding: 18, paddingTop: 16, gap: 16 }}>
          <FadeSlideIn delay={40}>
            <Text style={[label, { marginBottom: 6 }]}>{L.addr_studio}</Text>
            <TextInput
              style={fieldStyle}
              value={address}
              onChangeText={setAddress}
              onEndEditing={() => {
                if (address !== (data?.business_address ?? '')) void save({ business_address: address.trim() || null });
              }}
              placeholder="12 rue des Lilas, 75011 Paris"
              placeholderTextColor={colors.t3}
            />
          </FadeSlideIn>
          <FadeSlideIn delay={60}>
            <Text style={[label, { marginBottom: 6 }]}>{L.addr_access}</Text>
            <TextInput
              style={[fieldStyle, { minHeight: 76, fontSize: 14, color: colors.t2, lineHeight: 19.6, textAlignVertical: 'top' }]}
              value={access}
              onChangeText={setAccess}
              onEndEditing={() => {
                if (access !== (data?.access_info ?? '')) void save({ access_info: access.trim() || null });
              }}
              multiline
              placeholder="Digicode, floor, which door…"
              placeholderTextColor={colors.t3}
            />
          </FadeSlideIn>
          <FadeSlideIn delay={90}>
            <Text style={[label, { marginBottom: 9 }]}>{L.onb_addr_mode}</Text>
            <View style={{ gap: 9 }}>
              <RadioCard
                testID="addr-mode-private"
                selected={visibility === 'private'}
                title={L.onb_addr_priv}
                desc={L.onb_addr_priv_d}
                onPress={() => pickVisibility('private')}
              />
              <RadioCard
                testID="addr-mode-public"
                selected={visibility === 'public'}
                title={L.onb_addr_pub}
                desc={L.onb_addr_pub_d}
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
