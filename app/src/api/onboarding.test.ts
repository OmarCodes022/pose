import { createTenant } from './onboarding';
import type { ApiClient } from './client';
import type { TenantSettings } from './tenant';

describe('createTenant', () => {
  it('posts the onboarding fields and returns the created tenant', async () => {
    const settings: TenantSettings = {
      business_name: 'Chez Jamal',
      owner_name: null,
      role: null,
      app_locale: 'fr',
      languages: ['fr'],
      default_language: 'fr',
      timezone: 'Europe/Paris',
      confirmation_window_min: 45,
      approval_timeout_min: 15,
      approval_timeout_behavior: 'hold',
      overbook_ratio: 2,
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
    const client: ApiClient = { get: jest.fn(), post: jest.fn().mockResolvedValue(settings), patch: jest.fn(), delete: jest.fn() };

    const result = await createTenant(client, {
      business_name: 'Chez Jamal',
      languages: ['fr'],
      default_language: 'fr',
      timezone: 'Europe/Paris',
    });

    expect(client.post).toHaveBeenCalledWith('/tenants', {
      business_name: 'Chez Jamal',
      languages: ['fr'],
      default_language: 'fr',
      timezone: 'Europe/Paris',
    });
    expect(result).toEqual(settings);
  });
});
