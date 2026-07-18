import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { CalendarScreen } from '../screens/CalendarScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { InboxNavigator } from './InboxNavigator';
import type { RootTabParamList } from './types';

// SPEC.md section 10: Inbox / Calendar / Settings as the three bottom
// tabs, matching the app's three top-level sections.
const Tab = createBottomTabNavigator<RootTabParamList>();

export function RootTabNavigator() {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false }}>
      <Tab.Screen name="InboxStack" component={InboxNavigator} options={{ title: 'Inbox' }} />
      <Tab.Screen name="Calendar" component={CalendarScreen} options={{ headerShown: true }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ headerShown: true }} />
    </Tab.Navigator>
  );
}
