import {
  fetchAvailability,
  createRule,
  updateRule,
  deleteRule,
  createException,
  updateException,
  deleteException,
  type Availability,
  type WeeklyRule,
  type AvailabilityException,
} from './availability';
import type { ApiClient } from './client';

describe('fetchAvailability', () => {
  it('fetches weekly rules and exceptions', async () => {
    const availability: Availability = {
      weekly_rules: [
        { rule_id: 'r1', weekday: 0, start_time: '09:00:00', end_time: '18:00:00', service_id: null },
      ],
      exceptions: [
        { exception_id: 'e1', date_from: '2026-12-25', date_to: '2026-12-25', kind: 'closed', intervals: null },
      ],
    };
    const client: ApiClient = {
      get: jest.fn().mockResolvedValue(availability),
      post: jest.fn(),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await fetchAvailability(client);

    expect(result).toEqual(availability);
    expect(client.get).toHaveBeenCalledWith('/availability');
  });

  it('returns empty rules and exceptions when none are configured', async () => {
    const availability: Availability = { weekly_rules: [], exceptions: [] };
    const client: ApiClient = {
      get: jest.fn().mockResolvedValue(availability),
      post: jest.fn(),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await fetchAvailability(client);

    expect(result).toEqual(availability);
    expect(client.get).toHaveBeenCalledWith('/availability');
  });
});

describe('createRule', () => {
  it('posts the new rule input and returns the created rule', async () => {
    const rule: WeeklyRule = {
      rule_id: 'r2',
      weekday: 1,
      start_time: '09:00:00',
      end_time: '17:00:00',
      service_id: 'svc1',
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn().mockResolvedValue(rule), patch: jest.fn(), delete: jest.fn() };
    const input = { weekday: 1, start_time: '09:00', end_time: '17:00', service_id: 'svc1' };

    const result = await createRule(client, input);

    expect(client.post).toHaveBeenCalledWith('/availability/rules', input);
    expect(result).toEqual(rule);
  });
});

describe('updateRule', () => {
  it('patches a rule and returns the updated rule', async () => {
    const rule: WeeklyRule = {
      rule_id: 'r1',
      weekday: 0,
      start_time: '10:00:00',
      end_time: '18:00:00',
      service_id: null,
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(rule), delete: jest.fn() };

    const result = await updateRule(client, 'r1', { start_time: '10:00' });

    expect(client.patch).toHaveBeenCalledWith('/availability/rules/r1', { start_time: '10:00' });
    expect(result).toEqual(rule);
  });
});

describe('deleteRule', () => {
  it('deletes a rule by id', async () => {
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn().mockResolvedValue(undefined) };

    await expect(deleteRule(client, 'r1')).resolves.toBeUndefined();

    expect(client.delete).toHaveBeenCalledWith('/availability/rules/r1');
  });
});

describe('createException', () => {
  it('posts a closed exception and returns the created exception', async () => {
    const exception: AvailabilityException = {
      exception_id: 'e2',
      date_from: '2026-12-25',
      date_to: '2026-12-25',
      kind: 'closed',
      intervals: null,
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn().mockResolvedValue(exception), patch: jest.fn(), delete: jest.fn() };
    const input = { date_from: '2026-12-25', date_to: '2026-12-25', kind: 'closed' as const };

    const result = await createException(client, input);

    expect(client.post).toHaveBeenCalledWith('/availability/exceptions', input);
    expect(result).toEqual(exception);
  });

  it('posts a modified exception with intervals and returns the created exception', async () => {
    const exception: AvailabilityException = {
      exception_id: 'e3',
      date_from: '2026-12-31',
      date_to: '2026-12-31',
      kind: 'modified',
      intervals: [{ start: '10:00', end: '14:00' }],
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn().mockResolvedValue(exception), patch: jest.fn(), delete: jest.fn() };
    const input = {
      date_from: '2026-12-31',
      date_to: '2026-12-31',
      kind: 'modified' as const,
      intervals: [{ start: '10:00', end: '14:00' }],
    };

    const result = await createException(client, input);

    expect(client.post).toHaveBeenCalledWith('/availability/exceptions', input);
    expect(result).toEqual(exception);
  });
});

describe('updateException', () => {
  it('patches an exception and returns the updated exception', async () => {
    const exception: AvailabilityException = {
      exception_id: 'e1',
      date_from: '2026-12-24',
      date_to: '2026-12-26',
      kind: 'closed',
      intervals: null,
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(exception), delete: jest.fn() };

    const result = await updateException(client, 'e1', { date_to: '2026-12-26' });

    expect(client.patch).toHaveBeenCalledWith('/availability/exceptions/e1', { date_to: '2026-12-26' });
    expect(result).toEqual(exception);
  });
});

describe('deleteException', () => {
  it('deletes an exception by id', async () => {
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn().mockResolvedValue(undefined) };

    await expect(deleteException(client, 'e1')).resolves.toBeUndefined();

    expect(client.delete).toHaveBeenCalledWith('/availability/exceptions/e1');
  });
});
