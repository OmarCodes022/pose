import { describe, expect, it } from 'vitest';
import { computeTypingDelayMs, dispatchWithPacing } from './dispatch.js';

describe('computeTypingDelayMs', () => {
  it('never goes below the minimum delay for very short messages', () => {
    const delay = computeTypingDelayMs(1, () => 0);
    expect(delay).toBeGreaterThanOrEqual(800);
  });

  it('never exceeds the maximum delay for very long messages', () => {
    const delay = computeTypingDelayMs(10000, () => 0);
    expect(delay).toBeLessThanOrEqual(8000 + 500);
  });

  it('scales roughly with message length in between the bounds', () => {
    const short = computeTypingDelayMs(30, () => 0);
    const long = computeTypingDelayMs(100, () => 0);
    expect(long).toBeGreaterThan(short);
  });

  it('adds jitter on top of the base delay', () => {
    const withoutJitter = computeTypingDelayMs(50, () => 0);
    const withJitter = computeTypingDelayMs(50, () => 1);
    expect(withJitter).toBeGreaterThan(withoutJitter);
  });
});

describe('dispatchWithPacing', () => {
  it('sends typing, waits, then sends, in that order', async () => {
    const calls: string[] = [];
    const target = {
      sendTyping: async () => {
        calls.push('typing');
      },
      send: async () => {
        calls.push('send');
      },
    };
    await dispatchWithPacing('salut', target, {
      sleep: async () => {
        calls.push('sleep');
      },
      random: () => 0,
    });
    expect(calls).toEqual(['typing', 'sleep', 'send']);
  });

  it('waits for a delay derived from the message length', async () => {
    const delays: number[] = [];
    const target = { sendTyping: async () => {}, send: async () => {} };
    await dispatchWithPacing('a'.repeat(50), target, {
      sleep: async (ms) => {
        delays.push(ms);
      },
      random: () => 0,
    });
    expect(delays[0]).toBeGreaterThan(0);
  });
});
