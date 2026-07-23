import { describe, expect, it } from 'vitest';
import { createLogger, type LogLevel } from './log.js';

function captureLogger(base: Record<string, unknown> = {}) {
  const lines: { level: LogLevel; parsed: Record<string, unknown> }[] = [];
  const logger = createLogger(base, (level, line) => lines.push({ level, parsed: JSON.parse(line) }));
  return { logger, lines };
}

describe('createLogger', () => {
  it('emits one structured JSON line per event with component, level, and message', () => {
    const { logger, lines } = captureLogger();
    logger.info('worker started');
    expect(lines).toHaveLength(1);
    expect(lines[0]!.level).toBe('info');
    expect(lines[0]!.parsed).toMatchObject({ level: 'info', component: 'baileys-worker', msg: 'worker started' });
    expect(typeof lines[0]!.parsed.ts).toBe('string');
  });

  it('routes error level to the error sink so CloudWatch severity is right', () => {
    const { logger, lines } = captureLogger();
    logger.error('boom');
    expect(lines[0]!.level).toBe('error');
  });

  it('merges bound context from child into every line', () => {
    const { logger, lines } = captureLogger({ tenant_id: 't1' });
    logger.child({ attempt: 2 }).warn('reconnecting');
    expect(lines[0]!.parsed).toMatchObject({ tenant_id: 't1', attempt: 2, msg: 'reconnecting' });
  });

  it('flattens an Error field into name/message/stack rather than dropping it', () => {
    const { logger, lines } = captureLogger();
    logger.error('failed', { error: new Error('kaboom') });
    const err = lines[0]!.parsed.error as { name: string; message: string; stack: string };
    expect(err.name).toBe('Error');
    expect(err.message).toBe('kaboom');
    expect(typeof err.stack).toBe('string');
  });

  it('call-site fields override bound fields of the same name', () => {
    const { logger, lines } = captureLogger({ status: 'connecting' });
    logger.info('update', { status: 'linked' });
    expect(lines[0]!.parsed.status).toBe('linked');
  });
});
