import { fetchTenantExport, requestDataDeletion } from './dataPrivacy';
import type { ApiClient } from './client';

describe('fetchTenantExport', () => {
  it('fetches the export document', async () => {
    const exportData = { tenant: { business_name: 'Chez Test' }, customers: [] };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(exportData), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchTenantExport(client);

    expect(client.get).toHaveBeenCalledWith('/export');
    expect(result).toEqual(exportData);
  });
});

describe('requestDataDeletion', () => {
  it('posts the confirmation business name', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ status: 'deleted' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    await requestDataDeletion(client, 'Chez Test');

    expect(client.post).toHaveBeenCalledWith('/data-deletion', { confirm_business_name: 'Chez Test' });
  });
});
