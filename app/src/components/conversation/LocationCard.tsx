import { useTranslation } from 'react-i18next';
import { Linking, Pressable, Text, View } from 'react-native';
import { MapPinGlyph } from '../Glyphs';
import '../../i18n';
import { colors, fonts } from '../../theme';

// A location bubble body (design: m.isLoc): a 210px card, 96px map panel
// with the clay teardrop pin, and a --field footer strip carrying the
// address line. Content is our "lat,lng" payload; tapping opens the OS
// maps app. The design's gradient map art becomes a sage-tinted panel.
export function LocationCard({ content }: { content: string | null }) {
  const { t } = useTranslation();
  const parts = (content ?? '').split(',');
  const lat = parts[0]?.trim();
  const lng = parts[1]?.trim();
  const valid = !!lat && !!lng && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng));
  const open = () => {
    if (valid) void Linking.openURL(`https://maps.google.com/?q=${lat},${lng}`);
  };
  return (
    <Pressable onPress={open} disabled={!valid} accessibilityLabel={t('app_open_location')} style={{ width: 210, maxWidth: '100%', borderRadius: 11, overflow: 'hidden' }}>
      <View style={{ height: 96, backgroundColor: colors.sageDim, alignItems: 'center', justifyContent: 'center' }}>
        <MapPinGlyph size={22} color={colors.clay} dotColor={colors.s0} shadow />
      </View>
      <View style={{ paddingVertical: 8, paddingHorizontal: 10, backgroundColor: colors.field }}>
        <Text style={{ fontSize: 12.5, color: colors.t2, lineHeight: 17, fontFamily: fonts.body }}>
          {valid ? `${lat}, ${lng}` : t('app_location_unavailable')}
        </Text>
      </View>
    </Pressable>
  );
}
