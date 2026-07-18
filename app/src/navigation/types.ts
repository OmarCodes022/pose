import type { NavigatorScreenParams } from '@react-navigation/native';

export type InboxStackParamList = {
  InboxList: undefined;
  Conversation: { conversationId: string; customerName: string };
  CustomerSheet: { customerId: string; customerName: string };
};

// CustomerSheet is registered here too (also in InboxStackParamList)
// so a booking detail can link straight to its customer without
// cross-stack navigation - same screen component, mounted in both
// stacks.
export type CalendarStackParamList = {
  CalendarList: undefined;
  BookingDetail: { bookingId: string };
  NewBooking: { initialDate: string };
  CustomerSheet: { customerId: string; customerName: string };
};

export type RootTabParamList = {
  InboxStack: NavigatorScreenParams<InboxStackParamList> | undefined;
  Calendar: NavigatorScreenParams<CalendarStackParamList> | undefined;
  Settings: undefined;
};
