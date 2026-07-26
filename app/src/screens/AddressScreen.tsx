import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { AnimatedToggle, FadeSlideIn } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import { SegmentedControl } from '../components/SegmentedControl';
import { colors, fonts, radius } from '../theme';

// Address & access (isAddress): the studio address, arrival notes, and how
// the AI is allowed to reveal them. The Private/Public selector drives the
// tenant field address_visibility. In Private mode the address is held back
// and only sent once a customer confirms (share_address_on_confirm). In
// Public mode the AI may share it anytime and it is not tied to confirmations.
const L = {
  title: 'Address & access',
  studio: 'Studio address',
  access: 'Access notes',
  visibility: 'Address visibility',
  share: 'Share only after confirmation',
  share_help: 'Your address stays hidden until a client confirms (~30 min before the slot). No-shows never receive it.',
  public_help: 'The AI can share your address anytime while chatting. It will not be attached to appointment confirmations.',
} as const;

const VISIBILITY_OPTS = [
  { value: 'private', label: 'Private' },
  { value: 'public', label: 'Public' },
] as const;

export function AddressScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  const [address, setAddress] = useState('');
  const [access, setAccess] = useState('');
  // Sync the editable fields from freshly-fetched tenant data during render
  // (the React-recommended pattern) rather than a setState-in-effect: when
  // the query resolves or is invalidated after a save, `data` changes
  // identity and we adopt the server values.
  const [syncedData, setSyncedData] = useState(data);
  if (data !== syncedData) {
    setSyncedData(data);
    setAddress(data?.business_address ?? '');
    setAccess(data?.access_info ?? '');
  }

  async function save(update: Parameters<typeof updateTenantSettings>[1]) {
    await updateTenantSettings(client, update);
    void queryClient.invalidateQueries({ queryKey: ['tenant'] });
  }

  const share = data?.share_address_on_confirm ?? false;
  const visibility = data?.address_visibility ?? 'private';
  const fieldStyle = { backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14.5, color: colors.tx, fontFamily: fonts.body } as const;

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScreenHeader title={L.title} />
      <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 32 }}>
        <FadeSlideIn delay={0}>
          <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3, marginBottom: 8 }}>{L.visibility}</Text>
          <SegmentedControl
            testIDPrefix="address-visibility"
            variant="track"
            options={VISIBILITY_OPTS}
            value={visibility}
            onChange={(value) => { if (value !== visibility) void save({ address_visibility: value }); }}
          />
        </FadeSlideIn>
        <FadeSlideIn delay={40}>
          <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3, marginBottom: 6 }}>{L.studio}</Text>
          <TextInput style={fieldStyle} value={address} onChangeText={setAddress} onEndEditing={() => { if (address !== (data?.business_address ?? '')) void save({ business_address: address.trim() || null }); }} placeholder="12 rue des Lilas, 75011 Paris" placeholderTextColor={colors.t3} />
        </FadeSlideIn>
        <FadeSlideIn delay={60}>
          <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3, marginBottom: 6 }}>{L.access}</Text>
          <TextInput style={[fieldStyle, { minHeight: 76, fontSize: 14, textAlignVertical: 'top' }]} value={access} onChangeText={setAccess} onEndEditing={() => { if (access !== (data?.access_info ?? '')) void save({ access_info: access.trim() || null }); }} multiline placeholder="Digicode, floor, which door…" placeholderTextColor={colors.t3} />
        </FadeSlideIn>
        {visibility === 'private' ? (
          <FadeSlideIn delay={120} style={{ borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, paddingVertical: 14, paddingHorizontal: 15 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <Text style={{ flex: 1, fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx }}>{L.share}</Text>
              <AnimatedToggle testID="share-address-toggle" value={share} onPress={() => void save({ share_address_on_confirm: !share })} />
            </View>
            <Text style={{ fontSize: 12.5, color: colors.t3, lineHeight: 19, marginTop: 8, fontFamily: fonts.body }}>{L.share_help}</Text>
          </FadeSlideIn>
        ) : (
          <FadeSlideIn delay={120} style={{ borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, paddingVertical: 14, paddingHorizontal: 15 }}>
            <Text style={{ fontSize: 12.5, color: colors.t3, lineHeight: 19, fontFamily: fonts.body }}>{L.public_help}</Text>
          </FadeSlideIn>
        )}
      </ScrollView>
    </View>
  );
}
