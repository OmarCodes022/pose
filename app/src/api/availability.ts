import type { ApiClient } from './client';

// Matches services/api's availability_routes.py exactly.
export interface AvailabilityInterval {
  start: string;
  end: string;
}

export interface WeeklyRule {
  rule_id: string;
  weekday: number;
  start_time: string;
  end_time: string;
  service_id: string | null;
}

export interface AvailabilityException {
  exception_id: string;
  date_from: string;
  date_to: string;
  kind: 'closed' | 'modified';
  intervals: AvailabilityInterval[] | null;
}

export interface Availability {
  weekly_rules: WeeklyRule[];
  exceptions: AvailabilityException[];
}

export interface CreateRuleInput {
  weekday: number;
  start_time: string;
  end_time: string;
  service_id?: string;
}

export interface UpdateRuleInput {
  weekday?: number;
  start_time?: string;
  end_time?: string;
  service_id?: string;
}

export interface CreateExceptionInput {
  date_from: string;
  date_to: string;
  kind: 'closed' | 'modified';
  intervals?: AvailabilityInterval[];
}

export interface UpdateExceptionInput {
  date_from?: string;
  date_to?: string;
  kind?: 'closed' | 'modified';
  intervals?: AvailabilityInterval[];
}

export async function fetchAvailability(client: ApiClient): Promise<Availability> {
  return client.get<Availability>('/availability');
}

export async function createRule(client: ApiClient, input: CreateRuleInput): Promise<WeeklyRule> {
  return client.post<WeeklyRule>('/availability/rules', input);
}

export async function updateRule(client: ApiClient, ruleId: string, input: UpdateRuleInput): Promise<WeeklyRule> {
  return client.patch<WeeklyRule>(`/availability/rules/${ruleId}`, input);
}

export async function deleteRule(client: ApiClient, ruleId: string): Promise<void> {
  return client.delete(`/availability/rules/${ruleId}`);
}

export async function createException(
  client: ApiClient,
  input: CreateExceptionInput,
): Promise<AvailabilityException> {
  return client.post<AvailabilityException>('/availability/exceptions', input);
}

export async function updateException(
  client: ApiClient,
  exceptionId: string,
  input: UpdateExceptionInput,
): Promise<AvailabilityException> {
  return client.patch<AvailabilityException>(`/availability/exceptions/${exceptionId}`, input);
}

export async function deleteException(client: ApiClient, exceptionId: string): Promise<void> {
  return client.delete(`/availability/exceptions/${exceptionId}`);
}
