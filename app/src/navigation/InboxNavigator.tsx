import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ConversationScreen } from '../screens/ConversationScreen';
import { CustomerSheetScreen } from '../screens/CustomerSheetScreen';
import { InboxScreen } from '../screens/InboxScreen';
import { NewChatScreen } from '../screens/NewChatScreen';
import type { InboxStackParamList } from './types';

// SPEC.md section 10.1 -> 10.2 -> 10.3: list, drill into a
// conversation, drill into that customer's sheet.
const Stack = createNativeStackNavigator<InboxStackParamList>();

export function InboxNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="InboxList" component={InboxScreen} options={{ title: 'Inbox' }} />
      <Stack.Screen name="NewChat" component={NewChatScreen} options={{ title: 'New conversation' }} />
      <Stack.Screen name="Conversation" component={ConversationScreen} options={{ title: 'Conversation' }} />
      <Stack.Screen name="CustomerSheet" component={CustomerSheetScreen} options={{ title: 'Customer' }} />
    </Stack.Navigator>
  );
}
