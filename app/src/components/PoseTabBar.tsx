import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../theme';

// The posé bottom tab bar, ported 1:1 from the prototype: a --s2 bar with
// a top hairline and three CSS-drawn 22px icons (active --sage / inactive
// --t3) over 10.5px labels. The prototype also draws a home-indicator bar,
// but that is device chrome - the README says to use the platform's own -
// so here the safe-area inset provides that space instead. Replaces React
// Navigation's default bar via the Tab.Navigator `tabBar` prop.
// Labels resolve through i18n (the prototype's inbox/calendar/settings
// keys); an unknown route falls back to its raw route name.
const LABEL_KEYS: Record<string, string> = { InboxStack: 'inbox', Calendar: 'calendar', Settings: 'settings' };

function InboxIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 22, height: 22, borderRadius: 7, borderWidth: 2, borderColor: color }}>
      <View style={{ position: 'absolute', left: 3, right: 3, top: 6, height: 2, backgroundColor: color, borderRadius: 2 }} />
      <View style={{ position: 'absolute', left: 3, right: 8, top: 11, height: 2, backgroundColor: color, borderRadius: 2 }} />
    </View>
  );
}

function CalendarIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: color, overflow: 'visible' }}>
      <View style={{ position: 'absolute', left: -1, right: -1, top: 5, height: 2, backgroundColor: color }} />
      <View style={{ position: 'absolute', left: 3, top: -4, width: 2, height: 5, backgroundColor: color, borderRadius: 2 }} />
      <View style={{ position: 'absolute', right: 3, top: -4, width: 2, height: 5, backgroundColor: color, borderRadius: 2 }} />
    </View>
  );
}

function SettingsIcon({ color }: { color: string }) {
  return (
    <View
      style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color, alignItems: 'center', justifyContent: 'center' }}
    >
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}

const ICONS: Record<string, (p: { color: string }) => React.JSX.Element> = {
  InboxStack: InboxIcon,
  Calendar: CalendarIcon,
  Settings: SettingsIcon,
};

export function PoseTabBar({ state, navigation }: BottomTabBarProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: colors.s2, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 9, paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 4) }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-start' }}>
        {state.routes.map((route, index) => {
          const active = state.index === index;
          const color = active ? colors.sage : colors.t3;
          const Icon = ICONS[route.name] ?? SettingsIcon;
          return (
            <Pressable
              key={route.key}
              testID={`tab-${route.name}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!active && !event.defaultPrevented) navigation.navigate(route.name);
              }}
              style={{ flex: 1, alignItems: 'center', gap: 5, paddingTop: 2 }}
            >
              <Icon color={color} />
              <Text style={{ fontSize: 10.5, fontFamily: fonts.bodySemibold, color }}>{LABEL_KEYS[route.name] ? t(LABEL_KEYS[route.name]) : route.name}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
