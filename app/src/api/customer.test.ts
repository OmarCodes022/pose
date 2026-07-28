import { fetchCustomerDetail, searchCustomers, updateCustomer, type CustomerDetail, type CustomerSearchResult } from './customer';
import type { ApiClient } from './client';

describe('fetchCustomerDetail', () => {
  it('fetches a customer with bookings', async () => {
    const detail: CustomerDetail = {
      customer_id: 'cust1',
      display_name: 'Jamal',
      phone_number: '+15551234567',
      tags: ['vip', 'regular'],
      notes: 'Prefers morning slots',
      vip_note: 'Always tips well',
      blocked: false,
      no_show_count: 1,
      expired_count: 0,
      visit_count: 5,
      bookings: [
        {
          booking_id: 'b1',
          service_name: 'Haircut',
          starts_at: '2026-01-05T10:00:00+00:00',
          ends_at: '2026-01-05T10:30:00+00:00',
          state: 'confirmed',
          addr: '12 rue des Lilas, 75011 Paris',
        },
      ],
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(detail), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchCustomerDetail(client, 'cust1');

    expect(result).toEqual(detail);
    expect(client.get).toHaveBeenCalledWith('/customers/cust1');
  });

  it('fetches a customer with no bookings and null fields', async () => {
    const detail: CustomerDetail = {
      customer_id: 'cust2',
      display_name: null,
      phone_number: '+15559876543',
      tags: [],
      notes: null,
      vip_note: null,
      blocked: false,
      no_show_count: 0,
      expired_count: 0,
      visit_count: 0,
      bookings: [],
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(detail), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchCustomerDetail(client, 'cust2');

    expect(result).toEqual(detail);
    expect(client.get).toHaveBeenCalledWith('/customers/cust2');
  });
});

describe('updateCustomer', () => {
  it('patches the provided fields and returns the updated customer', async () => {
    const detail: CustomerDetail = {
      customer_id: 'cust1',
      display_name: 'Jamal B.',
      phone_number: '+15551234567',
      tags: ['vip'],
      notes: 'Prefers morning slots',
      vip_note: null,
      blocked: false,
      no_show_count: 1,
      expired_count: 0,
      visit_count: 5,
      bookings: [],
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(detail), delete: jest.fn() };

    const result = await updateCustomer(client, 'cust1', { display_name: 'Jamal B.', tags: ['vip'] });

    expect(client.patch).toHaveBeenCalledWith('/customers/cust1', { display_name: 'Jamal B.', tags: ['vip'] });
    expect(result).toEqual(detail);
  });

  it('patches blocked status', async () => {
    const detail: CustomerDetail = {
      customer_id: 'cust3',
      display_name: 'Sam',
      phone_number: '+15550001111',
      tags: [],
      notes: null,
      vip_note: null,
      blocked: true,
      no_show_count: 3,
      expired_count: 2,
      visit_count: 1,
      bookings: [],
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(detail), delete: jest.fn() };

    const result = await updateCustomer(client, 'cust3', { blocked: true });

    expect(client.patch).toHaveBeenCalledWith('/customers/cust3', { blocked: true });
    expect(result).toEqual(detail);
  });
});

describe('searchCustomers', () => {
  it('searches by query and unwraps the customers envelope', async () => {
    const results: CustomerSearchResult[] = [
      { customer_id: 'cust1', display_name: 'Jamal Benali', phone_number: '+15551234567' },
    ];
    const client: ApiClient = { get: jest.fn().mockResolvedValue({ customers: results }), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await searchCustomers(client, 'jamal');

    expect(client.get).toHaveBeenCalledWith('/customers?search=jamal');
    expect(result).toEqual(results);
  });

  it('url-encodes the search query', async () => {
    const client: ApiClient = { get: jest.fn().mockResolvedValue({ customers: [] }), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    await searchCustomers(client, 'a b&c');

    expect(client.get).toHaveBeenCalledWith('/customers?search=a%20b%26c');
  });
});
