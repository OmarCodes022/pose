import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import '../../i18n';
import { colors, em, fonts } from '../../theme';

// A photo bubble body (design: m.isImage): 200x132, radius 11, tapping
// opens the full-screen lightbox. The design's striped-gradient stand-in
// is replaced by the real image; when the file is not ready (or the
// presign expired) the labelled PHOTO placeholder card shows instead.

export const PHOTO_WIDTH = 200;
export const PHOTO_HEIGHT = 132;

// The design's placeholder look, minus the CSS gradients RN cannot draw:
// a blue-tinted panel with the mono PHOTO tag.
export function PhotoPlaceholder({ caption }: { caption: string | null }) {
  return (
    <View style={{ gap: 5 }}>
      <View
        style={{
          width: PHOTO_WIDTH,
          maxWidth: '100%',
          height: PHOTO_HEIGHT,
          borderRadius: 11,
          backgroundColor: colors.blueDim,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontFamily: fonts.mono, fontSize: 10.5, letterSpacing: em(10.5, 0.1), color: colors.t2 }}>PHOTO</Text>
      </View>
      {caption ? <Text style={{ fontSize: 14.5, color: colors.tx, fontFamily: fonts.body, marginHorizontal: 2 }}>{caption}</Text> : null}
    </View>
  );
}

export function PhotoMessage({ url, caption }: { url: string; caption: string | null }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);

  if (failed) return <PhotoPlaceholder caption={caption} />;

  return (
    <View style={{ gap: 5 }}>
      <Pressable onPress={() => setViewerOpen(true)} accessibilityLabel={t('app_open_photo')}>
        <View style={{ width: PHOTO_WIDTH, maxWidth: '100%', height: PHOTO_HEIGHT, borderRadius: 11, overflow: 'hidden', backgroundColor: colors.field }}>
          <Image
            testID="message-image"
            source={{ uri: url }}
            style={{ width: '100%', height: '100%' }}
            resizeMode="cover"
            onLoadEnd={() => setLoading(false)}
            onError={() => setFailed(true)}
          />
          {loading && (
            <View style={{ ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={colors.sage} />
            </View>
          )}
        </View>
      </Pressable>
      {caption ? <Text style={{ fontSize: 14.5, color: colors.tx, fontFamily: fonts.body, marginHorizontal: 2 }}>{caption}</Text> : null}
      <Lightbox url={url} visible={viewerOpen} onClose={() => setViewerOpen(false)} />
    </View>
  );
}

// The full-screen lightbox (design: lightboxOpen): rgba(5,5,5,.94) scrim,
// a 36px ✕ circle top-right, and the photo centred with 12px radius.
export function Lightbox({ url, visible, onClose }: { url: string; visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(5,5,5,0.94)' }}>
        <Pressable accessibilityLabel={t('app_close_photo')} onPress={onClose} style={StyleSheet.absoluteFill} />
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingVertical: 14, paddingHorizontal: 16 }}>
          <Pressable
            accessibilityLabel={t('app_close')}
            onPress={onClose}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: 'rgba(240,232,214,0.1)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: colors.tx, fontSize: 17 }}>✕</Text>
          </Pressable>
        </View>
        <View pointerEvents="none" style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 18, paddingBottom: 40 }}>
          <View style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 12, overflow: 'hidden' }}>
            <Image testID="message-image-full" source={{ uri: url }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
          </View>
        </View>
      </View>
    </Modal>
  );
}
