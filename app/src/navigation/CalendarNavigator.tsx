import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { BookingDetailScreen } from '../screens/BookingDetailScreen';
import { CalendarScreen } from '../screens/CalendarScreen';
import { CustomerSheetScreen } from '../screens/CustomerSheetScreen';
import { NewBookingScreen } from '../screens/NewBookingScreen';
import type { CalendarStackParamList } from './types';

// SPEC.md section 10.4: day view -> tap a booking -> detail, plus a
// manual create-booking flow. CustomerSheet is registered here too
// (also in InboxNavigator) so a booking detail can link straight to
// its customer without cross-stack navigation.
const Stack = createNativeStackNavigator<CalendarStackParamList>();

export function CalendarNavigator() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="CalendarList" component={CalendarScreen} options={{ title: 'Calendar' }} />
      <Stack.Screen name="BookingDetail" component={BookingDetailScreen} options={{ title: 'Booking' }} />
      <Stack.Screen name="NewBooking" component={NewBookingScreen} options={{ title: 'New booking' }} />
      <Stack.Screen name="CustomerSheet" component={CustomerSheetScreen} options={{ title: 'Customer' }} />
    </Stack.Navigator>
  );
}
