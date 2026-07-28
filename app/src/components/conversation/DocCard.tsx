import { useTranslation } from 'react-i18next';
import { Linking, Pressable, Text, View } from 'react-native';
import '../../i18n';
import { colors, fonts } from '../../theme';

// A document bubble body (design: m.isDoc): a 38x44 page thumb with a
// folded top-right corner and a mono PDF tag, next to the file name and
// (when known) size. Tapping opens the file in the OS handler.
export function DocCard({ name, sizeLabel, url }: { name: string; sizeLabel?: string | null; url: string | null }) {
  const { t } = useTranslation();
  const open = () => {
    if (url) void Linking.openURL(url);
  };
  return (
    <Pressable onPress={open} disabled={!url} accessibilityLabel={t('app_open_file', { name })} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 186 }}>
      <View
        style={{
          width: 38,
          height: 44,
          borderRadius: 6,
          backgroundColor: colors.field,
          borderWidth: 1,
          borderColor: colors.line2,
          alignItems: 'center',
          justifyContent: 'flex-end',
          paddingBottom: 6,
        }}
      >
        <Text style={{ fontFamily: fonts.mono, fontSize: 8, color: colors.clay }}>PDF</Text>
        <View
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: 11,
            height: 11,
            backgroundColor: colors.s1,
            borderLeftWidth: 1,
            borderBottomWidth: 1,
            borderColor: colors.line2,
            borderBottomLeftRadius: 4,
          }}
        />
      </View>
      <View style={{ minWidth: 0, flexShrink: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>
          {name}
        </Text>
        {sizeLabel ? <Text style={{ fontSize: 11.5, color: colors.t3, marginTop: 2, fontFamily: fonts.body }}>{sizeLabel}</Text> : null}
      </View>
    </Pressable>
  );
}
