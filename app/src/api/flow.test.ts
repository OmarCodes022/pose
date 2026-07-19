import { createFlowStep, fetchFlowSteps, updateFlowStep, type FlowStep } from './flow';
import type { ApiClient } from './client';

function step(overrides: Partial<FlowStep> = {}): FlowStep {
  return {
    step_id: 's1',
    order: 1,
    key: 'greeting',
    goal: 'Welcome the customer',
    instructions: { fr: 'Bonjour !' },
    required: true,
    data_captured: [],
    enabled: true,
    ...overrides,
  };
}

describe('fetchFlowSteps', () => {
  it('fetches and unwraps the steps envelope', async () => {
    const steps = [step()];
    const client: ApiClient = { get: jest.fn().mockResolvedValue({ steps }), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchFlowSteps(client);

    expect(client.get).toHaveBeenCalledWith('/flow-steps');
    expect(result).toEqual(steps);
  });
});

describe('createFlowStep', () => {
  it('posts the new step input and returns the created step', async () => {
    const created = step({ step_id: 's2', key: 'ask_pet_type', order: 5 });
    const client: ApiClient = { get: jest.fn(), post: jest.fn().mockResolvedValue(created), patch: jest.fn(), delete: jest.fn() };
    const input = { key: 'ask_pet_type', goal: 'Ask about the pet' };

    const result = await createFlowStep(client, input);

    expect(client.post).toHaveBeenCalledWith('/flow-steps', input);
    expect(result).toEqual(created);
  });
});

describe('updateFlowStep', () => {
  it('patches the provided fields and returns the updated step', async () => {
    const updated = step({ enabled: false });
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(updated), delete: jest.fn() };

    const result = await updateFlowStep(client, 's1', { enabled: false });

    expect(client.patch).toHaveBeenCalledWith('/flow-steps/s1', { enabled: false });
    expect(result).toEqual(updated);
  });

  it('patches the order field to reorder', async () => {
    const updated = step({ order: 3 });
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(updated), delete: jest.fn() };

    const result = await updateFlowStep(client, 's1', { order: 3 });

    expect(client.patch).toHaveBeenCalledWith('/flow-steps/s1', { order: 3 });
    expect(result).toEqual(updated);
  });
});
