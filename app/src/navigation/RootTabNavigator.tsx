import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SettingsScreen } from '../screens/SettingsScreen';
import { CalendarNavigator } from './CalendarNavigator';
import { InboxNavigator } from './InboxNavigator';
import type { RootTabParamList } from './types';

// SPEC.md section 10: Inbox / Calendar / Settings as the three bottom
// tabs, matching the app's three top-level sections. Calendar is now
// its own stack (list -> booking detail -> customer sheet / new
// booking), same shape as InboxNavigator.
const Tab = createBottomTabNavigator<RootTabParamList>();

export function RootTabNavigator() {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false }}>
      <Tab.Screen name="InboxStack" component={InboxNavigator} options={{ title: 'Inbox' }} />
      <Tab.Screen name="Calendar" component={CalendarNavigator} options={{ title: 'Calendar' }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ headerShown: true }} />
    </Tab.Navigator>
  );
}
