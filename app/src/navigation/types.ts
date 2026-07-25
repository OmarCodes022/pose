import type { NavigatorScreenParams } from '@react-navigation/native';

export type InboxStackParamList = {
  InboxList: undefined;
  NewChat: undefined;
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

// ServiceEdit with no serviceId is "create new"; with one is "edit
// existing" - same screen, same form, prefilled or not.
export type SettingsStackParamList = {
  SettingsHome: undefined;
  Services: undefined;
  ServiceEdit: { serviceId: string } | undefined;
  Hours: undefined;
  TenantSettings: undefined;
  FlowEditor: undefined;
  DataPrivacy: undefined;
  WhatsAppStatus: undefined;
  AppLanguage: undefined;
  Rules: undefined;
  Address: undefined;
  SmsSettings: undefined;
};

export type RootTabParamList = {
  InboxStack: NavigatorScreenParams<InboxStackParamList> | undefined;
  Calendar: NavigatorScreenParams<CalendarStackParamList> | undefined;
  Settings: NavigatorScreenParams<SettingsStackParamList> | undefined;
};
