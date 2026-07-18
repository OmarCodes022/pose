export type InboxStackParamList = {
  InboxList: undefined;
  Conversation: { conversationId: string; customerName: string };
  CustomerSheet: { customerId: string; customerName: string };
};

export type RootTabParamList = {
  InboxStack: undefined;
  Calendar: undefined;
  Settings: undefined;
};
