import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button, StyleSheet, View } from 'react-native';
import type { SettingsStackParamList } from '../navigation/types';

// SPEC.md section 10.5: services, horaires, languages, flow editor,
// AI personality, confirmation/timeout settings, WhatsApp link, data
// and privacy.
export function SettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SettingsStackParamList, 'SettingsHome'>>();

  return (
    <View style={styles.container}>
      <Button title="Services" onPress={() => navigation.navigate('Services')} />
      <Button title="Hours" onPress={() => navigation.navigate('Hours')} />
      <Button title="Languages & behavior" onPress={() => navigation.navigate('TenantSettings')} />
      <Button title="Conversation flow" onPress={() => navigation.navigate('FlowEditor')} />
      <Button title="WhatsApp" onPress={() => navigation.navigate('WhatsAppStatus')} />
      <Button title="Data & privacy" onPress={() => navigation.navigate('DataPrivacy')} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 12,
  },
});
