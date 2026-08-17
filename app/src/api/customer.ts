import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ApiClient } from './client';

// Matches services/api's customer_routes.py exactly. Fields the deployed
// backend may not return yet (price, language, created_at) are optional
// so the client tolerates both API generations.
export interface CustomerBooking {
  booking_id: string;
  service_name: string | null;
  starts_at: string;
  ends_at: string;
  state: string;
  price_min?: number | null;
  price_max?: number | null;
  // Address snapshot taken at confirmation time (ADDRESS_CHANGE.md section
  // 7): null means the booking predates the snapshot (or the studio had no
  // address yet) - render the CURRENT studio address for it instead.
  addr: string | null;
}

export interface CustomerDetail {
  customer_id: string;
  // display_name is the RAW manual override the owner set (nullable); it feeds
  // the rename field. Use resolved_name for what to SHOW.
  display_name: string | null;
  // The name to display, resolved server-side by precedence: override ->
  // saved contact name -> WhatsApp push name -> first_name -> phone number.
  // Optional: a backend that predates this feature omits it, so the screen
  // falls back to display_name / the route's customerName.
  resolved_name?: string | null;
  // The contact's WhatsApp profile-photo URL for the avatar; null/absent ->
  // the Avatar draws the neutral silhouette placeholder. wa_name/contact_name
  // are the raw signals behind resolved_name (exposed for completeness).
  photo_url?: string | null;
  wa_name?: string | null;
  contact_name?: string | null;
  phone_number: string;
  tags: string[];
  notes: string | null;
  vip_note: string | null;
  blocked: boolean;
  no_show_count: number;
  expired_count: number;
  visit_count: number;
  bookings: CustomerBooking[];
  active_language?: string | null;
  created_at?: string | null;
}

export interface CustomerUpdate {
  display_name?: string;
  tags?: string[];
  notes?: string;
  vip_note?: string | null;
  blocked?: boolean;
}

export interface CustomerSearchResult {
  customer_id: string;
  display_name: string | null;
  phone_number: string;
}

export async function fetchCustomerDetail(client: ApiClient, customerId: string): Promise<CustomerDetail> {
  return client.get<CustomerDetail>(`/customers/${customerId}`);
}

export async function updateCustomer(
  client: ApiClient,
  customerId: string,
  updates: CustomerUpdate,
): Promise<CustomerDetail> {
  return client.patch<CustomerDetail>(`/customers/${customerId}`, updates);
}

export async function searchCustomers(client: ApiClient, query: string): Promise<CustomerSearchResult[]> {
  const { customers } = await client.get<{ customers: CustomerSearchResult[] }>(
    `/customers?search=${encodeURIComponent(query)}`,
  );
  return customers;
}

// PATCH /customers/{id} accepts {tags: string[]} and {notes: string}
// (plus blocked etc). Optimistic mutation: the ['customer', id] cache is
// patched immediately so chips/notes/blocked update in place, rolled back
// if the server rejects (a deployed backend that predates the contract is
// expected to reject for now), and re-synced from the server either way.
export function useUpdateCustomer(client: ApiClient, customerId: string) {
  const queryClient = useQueryClient();
  const queryKey = ['customer', customerId];
  return useMutation({
    mutationFn: (updates: CustomerUpdate) => updateCustomer(client, customerId, updates),
    onMutate: async (updates: CustomerUpdate) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<CustomerDetail>(queryKey);
      if (previous) queryClient.setQueryData<CustomerDetail>(queryKey, { ...previous, ...updates });
      return { previous };
    },
    onError: (_error, _updates, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}
