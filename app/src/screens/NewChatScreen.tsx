import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchConversations } from '../api/conversations';
import { searchCustomers } from '../api/customer';
import { useApiClient } from '../api/useApiClient';
import { ScrIn } from '../components/anim';
import { avatarTint, initialsFor } from '../components/Avatar';
import { SearchGlyph } from '../components/Glyphs';
import type { InboxStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// New-conversation screen, ported 1:1 from the posé prototype (isNewChat
// screen): a sticky header with a back chevron + "New conversation" title
// and a "Name or phone number" search field, then a CONTACTS list of
// name-tinted avatars with a phone/"no number" subline. Typing runs the
// real /customers?search name+phone lookup (per customer_routes: this is
// exactly the endpoint that screen uses) and each hit opens that
// customer's sheet; with no query it lists the people you already have
// conversations with, tapping straight into the existing chat.
const L = {
  new_chat: 'New conversation',
  new_chat_ph: 'Name or phone number',
  contacts: 'Contacts',
  no_number: 'No number on file',
  // REGULAR badge intentionally omitted: neither the conversation summary
  // nor the customer-search payload returns tags, so there is no honest
  // signal for it. See DESIGN_TODO3_inbox.md (backend gap).
  search_none: 'No matches',
} as const;

type NewChatNav = NativeStackNavigationProp<InboxStackParamList, 'NewChat'>;

interface Pick {
  key: string;
  name: string;
  sub: string;
  onPress: () => void;
}

export function NewChatScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NewChatNav>();
  const [query, setQuery] = useState('');
  const q = query.trim();
  const searching = q.length > 0;

  const { data: conversations = [] } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => fetchConversations(client),
    enabled: !searching,
  });
  const { data: results = [], isLoading: searchLoading } = useQuery({
    queryKey: ['customer-search', q],
    queryFn: () => searchCustomers(client, q),
    enabled: searching,
  });

  const picks: Pick[] = searching
    ? results.map((c) => ({
        key: c.customer_id,
        name: c.display_name ?? 'Unknown',
        sub: c.phone_number || L.no_number,
        onPress: () =>
          navigation.navigate('CustomerSheet', {
            customerId: c.customer_id,
            customerName: c.display_name ?? 'Unknown',
          }),
      }))
    : conversations.map((c) => ({
        key: c.conversation_id,
        name: c.customer_name ?? 'Unknown',
        sub: L.no_number,
        onPress: () =>
          navigation.navigate('Conversation', {
            conversationId: c.conversation_id,
            customerName: c.customer_name ?? 'Unknown',
          }),
      }));

  const noResults = searching && !searchLoading && picks.length === 0;

  return (
    <ScrIn style={{ flex: 1, backgroundColor: colors.s0 }}>
      {/* Sticky header: back + title + search field */}
      <View
        style={{
          paddingTop: insets.top + 8,
          paddingHorizontal: 12,
          paddingBottom: 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
          backgroundColor: colors.s0,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable
            onPress={() => navigation.goBack()}
            accessibilityLabel="Back"
            hitSlop={8}
            style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 27, color: colors.sage, marginTop: -3 }}>{Platform.OS === 'android' ? '←' : '‹'}</Text>
          </Pressable>
          <Text style={{ fontSize: 17, fontFamily: fonts.bodyBold, color: colors.tx }}>{L.new_chat}</Text>
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            backgroundColor: colors.field,
            borderWidth: 1,
            borderColor: colors.line2,
            borderRadius: 12,
            paddingVertical: 9,
            paddingHorizontal: 12,
            marginTop: 10,
            marginHorizontal: 2,
          }}
        >
          <SearchGlyph />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={L.new_chat_ph}
            placeholderTextColor={colors.t3}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ flex: 1, minWidth: 0, fontSize: 14, fontFamily: fonts.body, color: colors.tx, padding: 0 }}
          />
        </View>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text
          style={{
            paddingTop: 16,
            paddingHorizontal: 18,
            paddingBottom: 8,
            fontSize: 11,
            fontFamily: fonts.bodyBold,
            letterSpacing: 1.43,
            textTransform: 'uppercase',
            color: colors.t3,
          }}
        >
          {L.contacts}
        </Text>

        {searchLoading ? (
          <View style={{ paddingVertical: 32, alignItems: 'center' }}>
            <ActivityIndicator color={colors.sage} />
          </View>
        ) : noResults ? (
          <Text style={{ paddingVertical: 32, paddingHorizontal: 24, textAlign: 'center', color: colors.t3, fontFamily: fonts.body, fontSize: 13.5 }}>
            {L.search_none}
          </Text>
        ) : (
          picks.map((p) => <ContactRow key={p.key} pick={p} />)
        )}
      </ScrollView>
    </ScrIn>
  );
}

function ContactRow({ pick }: { pick: Pick }) {
  const tint = avatarTint(pick.name);
  return (
    <Pressable
      onPress={pick.onPress}
      testID={`newchat-contact-${pick.key}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 13,
        paddingVertical: 12,
        paddingHorizontal: 18,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: 42,
          height: 42,
          borderRadius: radius.round,
          backgroundColor: tint.dim,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontSize: 17, fontFamily: fonts.serifMedium, color: tint.hue }}>{initialsFor(pick.name)}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 15, fontFamily: fonts.bodySemibold, color: colors.tx }}>{pick.name}</Text>
        <Text numberOfLines={1} style={{ fontSize: 12.5, fontFamily: fonts.body, color: colors.t3, marginTop: 2 }}>{pick.sub}</Text>
      </View>
    </Pressable>
  );
}
