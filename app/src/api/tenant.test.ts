import { fetchTenantSettings, updateTenantSettings, type TenantSettings } from './tenant';
import type { ApiClient } from './client';

describe('fetchTenantSettings', () => {
  it('fetches the caller tenant settings', async () => {
    const settings: TenantSettings = {
      business_name: 'Salon Belle',
      owner_name: 'Amina',
      role: null,
      app_locale: 'fr',
      languages: ['fr', 'en'],
      default_language: 'fr',
      timezone: 'Europe/Paris',
      confirmation_window_min: 45,
      approval_timeout_min: 15,
      approval_timeout_behavior: 'hold',
      overbook_ratio: 2,
      quiet_hours: { start: '22:00', end: '08:00' },
      ai_personality: { tone: 'friendly', tutoiement: true, length: 'short', emoji: true },
      ai_globally_paused: false,
    addr_street: null,
    addr_city: null,
    addr_zip: null,
    addr_access_txt: null,
    share_address_on_confirm: false,
    address_visibility: 'private',
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(settings), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchTenantSettings(client);

    expect(result).toEqual(settings);
    expect(client.get).toHaveBeenCalledWith('/tenant');
  });

  it('fetches settings with null quiet_hours and ai_personality', async () => {
    const settings: TenantSettings = {
      business_name: 'Barber Shop',
      owner_name: null,
      role: null,
      app_locale: 'en',
      languages: ['en'],
      default_language: 'en',
      timezone: 'America/New_York',
      confirmation_window_min: 30,
      approval_timeout_min: 10,
      approval_timeout_behavior: 'auto_approve',
      overbook_ratio: 1,
      quiet_hours: null,
      ai_personality: null,
      ai_globally_paused: false,
    addr_street: null,
    addr_city: null,
    addr_zip: null,
    addr_access_txt: null,
    share_address_on_confirm: false,
    address_visibility: 'private',
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(settings), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchTenantSettings(client);

    expect(result).toEqual(settings);
    expect(client.get).toHaveBeenCalledWith('/tenant');
  });
});

describe('updateTenantSettings', () => {
  it('patches a mix of scalar and object fields and returns the updated settings', async () => {
    const settings: TenantSettings = {
      business_name: 'Salon Belle',
      owner_name: 'Amina',
      role: null,
      app_locale: 'fr',
      languages: ['fr', 'en'],
      default_language: 'fr',
      timezone: 'Europe/Paris',
      confirmation_window_min: 60,
      approval_timeout_min: 15,
      approval_timeout_behavior: 'auto_approve',
      overbook_ratio: 2,
      quiet_hours: { start: '23:00', end: '07:00' },
      ai_personality: { tone: 'formal', tutoiement: false },
      ai_globally_paused: false,
    addr_street: null,
    addr_city: null,
    addr_zip: null,
    addr_access_txt: null,
    share_address_on_confirm: false,
    address_visibility: 'private',
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(settings), delete: jest.fn() };

    const result = await updateTenantSettings(client, {
      confirmation_window_min: 60,
      approval_timeout_behavior: 'auto_approve',
      quiet_hours: { start: '23:00', end: '07:00' },
      ai_personality: { tone: 'formal', tutoiement: false },
    });

    expect(client.patch).toHaveBeenCalledWith('/tenant', {
      confirmation_window_min: 60,
      approval_timeout_behavior: 'auto_approve',
      quiet_hours: { start: '23:00', end: '07:00' },
      ai_personality: { tone: 'formal', tutoiement: false },
    });
    expect(result).toEqual(settings);
  });

  it('patches a single field', async () => {
    const settings: TenantSettings = {
      business_name: 'Barber Shop',
      owner_name: null,
      role: null,
      app_locale: 'en',
      languages: ['en'],
      default_language: 'en',
      timezone: 'America/New_York',
      confirmation_window_min: 30,
      approval_timeout_min: 10,
      approval_timeout_behavior: 'hold',
      overbook_ratio: 3,
      quiet_hours: null,
      ai_personality: null,
      ai_globally_paused: false,
    addr_street: null,
    addr_city: null,
    addr_zip: null,
    addr_access_txt: null,
    share_address_on_confirm: false,
    address_visibility: 'private',
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(settings), delete: jest.fn() };

    const result = await updateTenantSettings(client, { overbook_ratio: 3 });

    expect(client.patch).toHaveBeenCalledWith('/tenant', { overbook_ratio: 3 });
    expect(result).toEqual(settings);
  });
});
