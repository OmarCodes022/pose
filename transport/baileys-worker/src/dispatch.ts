/**
 * Human-like send pacing (SPEC.md section 9.3): typing presence on,
 * delay proportional to message length plus random jitter, before
 * every send. computeTypingDelayMs is a pure function of message
 * length so it is trivially testable without faking wall-clock time.
 */

const MS_PER_CHARACTER = 40; // roughly a fast typist
const MIN_DELAY_MS = 800;
const MAX_DELAY_MS = 8000;
const JITTER_MS = 500;

export function computeTypingDelayMs(messageLength: number, random: () => number = Math.random): number {
  const base = Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, messageLength * MS_PER_CHARACTER));
  const jitter = random() * JITTER_MS;
  return Math.round(base + jitter);
}

export interface DispatchTarget {
  sendTyping(): Promise<void>;
  send(): Promise<void>;
}

export interface DispatchOptions {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export async function dispatchWithPacing(text: string, target: DispatchTarget, options: DispatchOptions = {}): Promise<void> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const delayMs = computeTypingDelayMs(text.length, options.random);
  await target.sendTyping();
  await sleep(delayMs);
  await target.send();
}
