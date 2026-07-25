import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { ScreenHeader } from '../components/ScreenHeader';
import { colors, fonts, radius } from '../theme';

// Address & access (isAddress): the studio address, arrival notes, and
// whether the AI shares them once a customer confirms. Wired to the
// tenant fields business_address / access_info / share_address_on_confirm.
const L = {
  title: 'Address & access',
  studio: 'Studio address',
  access: 'Access notes',
  share: 'Share only after confirmation',
  share_help: 'Your address stays hidden until a client confirms (~30 min before the slot). No-shows never receive it.',
} as const;

export function AddressScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  const [address, setAddress] = useState('');
  const [access, setAccess] = useState('');
  useEffect(() => {
    if (data) {
      setAddress(data.business_address ?? '');
      setAccess(data.access_info ?? '');
    }
  }, [data]);

  async function save(update: Parameters<typeof updateTenantSettings>[1]) {
    await updateTenantSettings(client, update);
    void queryClient.invalidateQueries({ queryKey: ['tenant'] });
  }

  const share = data?.share_address_on_confirm ?? false;
  const fieldStyle = { backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14.5, color: colors.tx, fontFamily: fonts.body } as const;

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScreenHeader title={L.title} />
      <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 32 }}>
        <View>
          <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.5, textTransform: 'uppercase', color: colors.t3, marginBottom: 6 }}>{L.studio}</Text>
          <TextInput style={fieldStyle} value={address} onChangeText={setAddress} onEndEditing={() => { if (address !== (data?.business_address ?? '')) void save({ business_address: address.trim() || null }); }} placeholder="12 rue des Lilas, 75011 Paris" placeholderTextColor={colors.t3} />
        </View>
        <View>
          <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.5, textTransform: 'uppercase', color: colors.t3, marginBottom: 6 }}>{L.access}</Text>
          <TextInput style={[fieldStyle, { minHeight: 76, textAlignVertical: 'top' }]} value={access} onChangeText={setAccess} onEndEditing={() => { if (access !== (data?.access_info ?? '')) void save({ access_info: access.trim() || null }); }} multiline placeholder="Digicode, floor, which door…" placeholderTextColor={colors.t3} />
        </View>
        <View style={{ borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, paddingVertical: 14, paddingHorizontal: 15 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <Text style={{ flex: 1, fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx }}>{L.share}</Text>
            <Pressable
              testID="share-address-toggle"
              onPress={() => void save({ share_address_on_confirm: !share })}
              style={{ width: 46, height: 27, borderRadius: radius.xl, backgroundColor: share ? colors.sage : colors.s3, padding: 2.5, flexDirection: 'row', justifyContent: share ? 'flex-end' : 'flex-start' }}
            >
              <View style={{ width: 22, height: 22, borderRadius: radius.round, backgroundColor: colors.white }} />
            </Pressable>
          </View>
          <Text style={{ fontSize: 12.5, color: colors.t3, lineHeight: 19, marginTop: 8, fontFamily: fonts.body }}>{L.share_help}</Text>
        </View>
      </ScrollView>
    </View>
  );
}
