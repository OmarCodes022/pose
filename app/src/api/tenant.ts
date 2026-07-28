import type { ApiClient } from './client';

// Matches services/api's tenant_routes.py exactly.
export interface QuietHours {
  start: string;
  end: string;
}

export interface AiPersonality {
  tone?: string;
  tutoiement?: boolean;
  length?: string;
  emoji?: boolean;
}

export interface TenantSettings {
  business_name: string;
  owner_name: string | null;
  role: string | null;
  app_locale: string;
  languages: string[];
  default_language: string;
  timezone: string;
  confirmation_window_min: number;
  approval_timeout_min: number;
  approval_timeout_behavior: 'hold' | 'auto_approve';
  overbook_ratio: number;
  quiet_hours: QuietHours | null;
  ai_personality: AiPersonality | null;
  ai_globally_paused: boolean;
  // Structured studio address (ADDRESS_CHANGE.md): the single source of a
  // booking address. Superseded business_address / access_info / city are
  // gone - the API no longer returns or accepts them.
  addr_street: string | null;
  addr_city: string | null;
  addr_zip: string | null;
  addr_access_txt: string | null;
  share_address_on_confirm: boolean;
  address_visibility: 'private' | 'public';
  // Flat AI-personality fields (a parallel backend workstream adds the
  // matching tenant columns). Optional: absent from responses and PATCHes
  // 4xx until that lands - callers save optimistically and roll back.
  tone?: string | null;
  msg_len?: string | null;
}

export type TenantSettingsUpdate = Partial<TenantSettings>;

export async function fetchTenantSettings(client: ApiClient): Promise<TenantSettings> {
  return client.get<TenantSettings>('/tenant');
}

export async function updateTenantSettings(
  client: ApiClient,
  updates: TenantSettingsUpdate,
): Promise<TenantSettings> {
  return client.patch<TenantSettings>('/tenant', updates);
}
