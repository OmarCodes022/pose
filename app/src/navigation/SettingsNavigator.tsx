import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AddressScreen } from '../screens/AddressScreen';
import { AppLanguageScreen } from '../screens/AppLanguageScreen';
import { DataPrivacyScreen } from '../screens/DataPrivacyScreen';
import { FlowEditorScreen } from '../screens/FlowEditorScreen';
import { HoursScreen } from '../screens/HoursScreen';
import { RulesScreen } from '../screens/RulesScreen';
import { ServiceEditScreen } from '../screens/ServiceEditScreen';
import { ServicesScreen } from '../screens/ServicesScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { SmsSettingsScreen } from '../screens/SmsSettingsScreen';
import { TenantSettingsScreen } from '../screens/TenantSettingsScreen';
import { WhatsAppStatusScreen } from '../screens/WhatsAppStatusScreen';
import type { SettingsStackParamList } from './types';

// SPEC.md section 10.5: a home menu, then one stack screen per
// settings area built so far (services, horaires, tenant-level
// scalar/language/personality settings, flow editor, data & privacy,
// WhatsApp session status).
const Stack = createNativeStackNavigator<SettingsStackParamList>();

export function SettingsNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="SettingsHome" component={SettingsScreen} options={{ title: 'Settings' }} />
      <Stack.Screen name="Services" component={ServicesScreen} options={{ title: 'Services' }} />
      <Stack.Screen name="ServiceEdit" component={ServiceEditScreen} options={{ title: 'Service' }} />
      <Stack.Screen name="Hours" component={HoursScreen} options={{ title: 'Hours' }} />
      <Stack.Screen name="TenantSettings" component={TenantSettingsScreen} options={{ title: 'Languages & behavior' }} />
      <Stack.Screen name="FlowEditor" component={FlowEditorScreen} options={{ title: 'Conversation flow' }} />
      <Stack.Screen name="DataPrivacy" component={DataPrivacyScreen} options={{ title: 'Data & privacy' }} />
      <Stack.Screen name="WhatsAppStatus" component={WhatsAppStatusScreen} options={{ title: 'WhatsApp' }} />
      <Stack.Screen name="AppLanguage" component={AppLanguageScreen} options={{ title: 'App language' }} />
      <Stack.Screen name="Rules" component={RulesScreen} options={{ title: 'Booking rules' }} />
      <Stack.Screen name="Address" component={AddressScreen} options={{ title: 'Address & access' }} />
      <Stack.Screen name="SmsSettings" component={SmsSettingsScreen} options={{ title: 'SMS' }} />
    </Stack.Navigator>
  );
}
