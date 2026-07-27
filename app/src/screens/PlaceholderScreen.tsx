import { Text, View } from 'react-native';
import { Entrance } from '../components/anim';
import { colors, fonts, text } from '../theme';

// A stub screen for routes whose real screen has not been built yet,
// dressed in the posé tokens so it never breaks the app's look. Currently
// unmounted (every settings route has a real screen); kept for future
// scaffolding.
export function PlaceholderScreen({ title }: { title: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.s0, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <Entrance style={{ alignItems: 'center' }}>
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: text.statusTitle, color: colors.tx, marginBottom: 8 }}>{title}</Text>
        <Text style={{ fontSize: text.buttonSm, color: colors.t3, fontFamily: fonts.body }}>Coming soon</Text>
      </Entrance>
    </View>
  );
}
