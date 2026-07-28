import { useQuery } from '@tanstack/react-query';
import { fetchServices } from '../api/services';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';

// The blocked-AI gate (handoff README, "implement this precisely"): the
// AI is unavailable without at least one ACTIVE service or without a
// street AND a city on the structured address (postcode and access notes
// are optional - ADDRESS_CHANGE.md section 5). One derivation for every
// surface - pill, banners, kill-switch row, conversation suppressions,
// approval badges, calendar degradation - so no screen can disagree with
// another. Semantics mirror the backend's tenant_ai_blocked (zero active
// services OR btrim(addr_street) = '' OR btrim(addr_city) = '') exactly.
export type AiBlockedReason = 'services' | 'address';

export function useAiBlocked(): {
  /** True once either gap is confirmed by loaded data. Loading counts as not blocked. */
  blocked: boolean;
  /** The screen to route "Finish setup" to; services wins when both are missing. */
  reason: AiBlockedReason | null;
  noServices: boolean;
  noAddress: boolean;
  /** True while either query is still loading (screens avoid flashing states). */
  loading: boolean;
} {
  const client = useApiClient();
  // refetchOnWindowFocus so closing a setup gap (adding a service, saving the
  // address) unblocks every surface as soon as the provider returns to it.
  const { data: tenant } = useQuery({
    queryKey: ['tenant'],
    queryFn: () => fetchTenantSettings(client),
    refetchOnWindowFocus: true,
  });
  const { data: services } = useQuery({
    queryKey: ['services'],
    queryFn: () => fetchServices(client),
    refetchOnWindowFocus: true,
  });

  // The default services endpoint returns ACTIVE services only (backend
  // list_services, include_inactive omitted), so an empty list means no
  // active service exists - the exact gate condition.
  const noServices = services !== undefined && services.length === 0;
  const noAddress = tenant !== undefined && (!(tenant.addr_street ?? '').trim() || !(tenant.addr_city ?? '').trim());
  return {
    blocked: noServices || noAddress,
    reason: noServices ? 'services' : noAddress ? 'address' : null,
    noServices,
    noAddress,
    loading: tenant === undefined || services === undefined,
  };
}
