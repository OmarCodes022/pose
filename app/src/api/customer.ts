import type { ApiClient } from './client';

// Matches services/api's customer_routes.py exactly.
export interface CustomerBooking {
  booking_id: string;
  service_name: string | null;
  starts_at: string;
  ends_at: string;
  state: string;
}

export interface CustomerDetail {
  customer_id: string;
  display_name: string | null;
  phone_number: string;
  tags: string[];
  notes: string | null;
  vip_note: string | null;
  blocked: boolean;
  no_show_count: number;
  expired_count: number;
  visit_count: number;
  bookings: CustomerBooking[];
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
