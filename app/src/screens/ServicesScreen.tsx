import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchServices, type Service } from '../api/services';
import { useApiClient } from '../api/useApiClient';
import { Entrance, PressableScale } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import type { SettingsStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// Services list, ported 1:1 from the posé prototype (isServices screen):
// a tinted-dot row per service with name + "duration · price" meta and an
// Active/Inactive tag, plus a "+ Add service" affordance. When the list is
// empty the design's danger card explains that the AI stays off without at
// least one service (part of the blocked-AI gate). SPEC.md 10.5: inactive
// services stay visible (deactivating is the "delete") so a provider can
// reactivate one. All copy is the design's English strings; all data is
// the real /services API.
const L = {
  set_services: 'Services',
  add_service: 'Add service',
  svc_active: 'Active',
  svc_inactive: 'Inactive',
  svc_empty_title: 'No services yet',
  ai_blocked_why:
    'Your AI needs at least one service and your address before it can reply. Without them it would quote prices it does not have, or send clients nowhere.',
} as const;

// The design cycles four hues down the list; we key off list order so a
// service keeps its colour across renders without a backend field.
const TINTS = [
  { dim: colors.sageDim, hue: colors.sage },
  { dim: colors.clayDim, hue: colors.clay },
  { dim: colors.amberDim, hue: colors.amber },
  { dim: colors.blueDim, hue: colors.blue },
] as const;

function priceLabel(min: number | null, max: number | null): string | null {
  if (min === null) return null;
  if (max !== null && max !== min) return `${min}–${max} €`;
  return `${min} €`;
}

function metaLabel(service: Service): string {
  const price = priceLabel(service.price_min, service.price_max);
  return price ? `${service.duration_min} min · ${price}` : `${service.duration_min} min`;
}

type Nav = NativeStackNavigationProp<SettingsStackParamList, 'Services'>;

export function ServicesScreen() {
  const navigation = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const client = useApiClient();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['services', 'all'],
    queryFn: () => fetchServices(client, true),
  });

  const services = data ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <Entrance>
        <ScreenHeader title={L.set_services} />
      </Entrance>
      <ScrollView contentContainerStyle={{ paddingBottom: 20 + insets.bottom }} showsVerticalScrollIndicator={false}>
        {isLoading ? (
          <Entrance style={{ paddingVertical: 48, alignItems: 'center' }}>
            <ActivityIndicator color={colors.sage} />
          </Entrance>
        ) : isError ? (
          <Entrance style={{ paddingVertical: 40, alignItems: 'center' }}>
            <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load services.</Text>
          </Entrance>
        ) : services.length === 0 ? (
          // The design's blocked-AI empty state: a danger card naming the gap
          // and its consequence (prototype noServices card).
          <Entrance
            style={{
              marginTop: 16,
              marginHorizontal: 18,
              marginBottom: 4,
              padding: 15,
              borderRadius: radius.card,
              backgroundColor: 'rgba(229,143,130,0.1)',
              borderWidth: 1,
              borderColor: 'rgba(229,143,130,0.3)',
            }}
          >
            <Text style={{ fontSize: 14, fontFamily: fonts.bodyBold, color: colors.danger }}>{L.svc_empty_title}</Text>
            <Text style={{ fontSize: 12.5, color: colors.t2, lineHeight: 18.75, marginTop: 5, fontFamily: fonts.body }}>
              {L.ai_blocked_why}
            </Text>
          </Entrance>
        ) : (
          <View style={{ paddingVertical: 6 }}>
            {services.map((item, index) => (
              <Entrance key={item.service_id} delay={index * 45}>
                <ServiceRow
                  item={item}
                  tint={TINTS[index % TINTS.length]}
                  onPress={() => navigation.navigate('ServiceEdit', { serviceId: item.service_id })}
                />
              </Entrance>
            ))}
          </View>
        )}

        <Entrance delay={services.length * 45 + 30} style={{ paddingHorizontal: 18, paddingTop: 16 }}>
          <PressableScale
            onPress={() => navigation.navigate('ServiceEdit', undefined)}
            style={{
              paddingVertical: 13,
              borderRadius: 13,
              borderWidth: 1.5,
              borderColor: colors.line2,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 7,
            }}
          >
            <Text style={{ fontSize: 17, color: colors.sage, fontFamily: fonts.bodyBold, marginTop: -2 }}>+</Text>
            <Text style={{ fontSize: 14, color: colors.sage, fontFamily: fonts.bodySemibold }}>{L.add_service}</Text>
          </PressableScale>
        </Entrance>
      </ScrollView>
    </View>
  );
}

function ServiceRow({ item, tint, onPress }: { item: Service; tint: (typeof TINTS)[number]; onPress: () => void }) {
  const activeColor = item.active ? colors.sage : colors.t3;
  return (
    <PressableScale
      onPress={onPress}
      testID={`service-${item.service_id}`}
      baseOpacity={item.active ? 1 : 0.55}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 13,
        paddingVertical: 13,
        paddingHorizontal: 18,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
    >
      <View style={{ width: 44, height: 44, borderRadius: 13, backgroundColor: tint.dim, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: tint.hue }} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 15.5, fontFamily: fonts.bodySemibold, letterSpacing: 0.155, color: colors.tx }}>
          {item.name ?? 'Untitled service'}
        </Text>
        <Text style={{ fontSize: 13, color: colors.t2, marginTop: 1, fontFamily: fonts.body }}>{metaLabel(item)}</Text>
      </View>
      <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.44, textTransform: 'uppercase', color: activeColor }}>
        {item.active ? L.svc_active : L.svc_inactive}
      </Text>
    </PressableScale>
  );
}

