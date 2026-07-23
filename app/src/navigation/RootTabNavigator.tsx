import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { PoseTabBar } from '../components/PoseTabBar';
import { CalendarNavigator } from './CalendarNavigator';
import { InboxNavigator } from './InboxNavigator';
import { SettingsNavigator } from './SettingsNavigator';
import type { RootTabParamList } from './types';

// SPEC.md section 10: Inbox / Calendar / Settings as the three bottom
// tabs, matching the app's three top-level sections. All three are
// now their own stack navigators. The bar itself is the posé custom
// tab bar (PoseTabBar); each screen draws its own header, so native
// headers stay hidden.
const Tab = createBottomTabNavigator<RootTabParamList>();

export function RootTabNavigator() {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false }} tabBar={(props) => <PoseTabBar {...props} />}>
      <Tab.Screen name="InboxStack" component={InboxNavigator} options={{ title: 'Inbox' }} />
      <Tab.Screen name="Calendar" component={CalendarNavigator} options={{ title: 'Calendar' }} />
      <Tab.Screen name="Settings" component={SettingsNavigator} options={{ title: 'Settings' }} />
    </Tab.Navigator>
  );
}
