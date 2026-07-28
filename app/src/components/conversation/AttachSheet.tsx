import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { SheetUp } from '../anim';
import { CameraGlyph, DocGlyph, MapPinGlyph, PhotoGlyph } from '../Glyphs';
import '../../i18n';
import { colors, fonts } from '../../theme';

// The composer's + sheet (design: attachOpen): Photo / Camera / Document /
// Location as four 58px tinted icon circles (blue / sage / amber / clay).
// Photo and Camera are wired to the real image pipeline; Document and
// Location surface the transport gap via onUnsupported (POST /messages
// only accepts text and image kinds today) instead of faking a send.
// Labels are the design's att_* keys.

export type AttachKind = 'photo' | 'camera' | 'document' | 'location';

export function AttachSheet({ onClose, onPick }: { onClose: () => void; onPick: (kind: AttachKind) => void }) {
  const { t } = useTranslation();
  const pick = (kind: AttachKind) => {
    onClose();
    onPick(kind);
  };
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 40, justifyContent: 'flex-end' }}>
      <Pressable
        accessibilityLabel={t('app_close_attachments')}
        onPress={onClose}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(5,5,5,0.55)' }}
      />
      <SheetUp
        style={{
          backgroundColor: colors.s2,
          borderTopLeftRadius: 22,
          borderTopRightRadius: 22,
          borderTopWidth: 1,
          borderTopColor: colors.line2,
          paddingTop: 8,
          paddingHorizontal: 18,
          paddingBottom: 22,
        }}
      >
        <View style={{ width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line2, alignSelf: 'center', marginTop: 4, marginBottom: 16 }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <AttachOption
            label={t('att_photo')}
            tint={colors.blueDim}
            border="rgba(157,180,208,0.3)"
            icon={<PhotoGlyph color={colors.blue} />}
            onPress={() => pick('photo')}
          />
          <AttachOption
            label={t('att_camera')}
            tint={colors.sageDim}
            border="rgba(168,198,160,0.3)"
            icon={<CameraGlyph color={colors.sage} />}
            onPress={() => pick('camera')}
          />
          <AttachOption
            label={t('att_doc')}
            tint={colors.amberDim}
            border="rgba(226,192,138,0.3)"
            icon={<DocGlyph color={colors.amber} />}
            onPress={() => pick('document')}
          />
          <AttachOption
            label={t('att_loc')}
            tint={colors.clayDim}
            border="rgba(221,165,136,0.3)"
            icon={<MapPinGlyph size={18} color={colors.clay} dotColor={colors.clay} outline />}
            onPress={() => pick('location')}
          />
        </View>
      </SheetUp>
    </View>
  );
}

function AttachOption({
  label,
  tint,
  border,
  icon,
  onPress,
}: {
  label: string;
  tint: string;
  border: string;
  icon: React.ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} style={{ flex: 1, alignItems: 'center', gap: 9 }}>
      <View
        style={{
          width: 58,
          height: 58,
          borderRadius: 29,
          backgroundColor: tint,
          borderWidth: 1,
          borderColor: border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon}
      </View>
      <Text style={{ fontSize: 12, fontFamily: fonts.bodySemibold, color: colors.t2 }}>{label}</Text>
    </Pressable>
  );
}
