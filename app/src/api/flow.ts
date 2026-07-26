import type { ApiClient } from './client';

// Matches services/api's flow_routes.py exactly.
export interface FlowStep {
  step_id: string;
  order: number;
  key: string;
  goal: string | null;
  instructions: Record<string, string>;
  required: boolean;
  data_captured: string[];
  enabled: boolean;
}

export interface CreateFlowStepInput {
  key: string;
  goal?: string;
  instructions?: Record<string, string>;
  required?: boolean;
  data_captured?: string[];
  order?: number;
}

export interface UpdateFlowStepInput {
  key?: string;
  goal?: string;
  instructions?: Record<string, string>;
  required?: boolean;
  data_captured?: string[];
  enabled?: boolean;
  order?: number;
}

export async function fetchFlowSteps(client: ApiClient): Promise<FlowStep[]> {
  const { steps } = await client.get<{ steps: FlowStep[] }>('/flow-steps');
  return steps;
}

export async function createFlowStep(client: ApiClient, input: CreateFlowStepInput): Promise<FlowStep> {
  return client.post<FlowStep>('/flow-steps', input);
}

export async function updateFlowStep(client: ApiClient, stepId: string, input: UpdateFlowStepInput): Promise<FlowStep> {
  return client.patch<FlowStep>(`/flow-steps/${stepId}`, input);
}

export async function deleteFlowStep(client: ApiClient, stepId: string): Promise<void> {
  return client.delete(`/flow-steps/${stepId}`);
}
