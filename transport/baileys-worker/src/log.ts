/**
 * Structured JSON logging for the Baileys worker. One line per event,
 * parseable in CloudWatch Logs Insights, always carrying the component
 * and whatever context (tenant_id, attempt, reason) the caller binds
 * via child(). Levels map to stdout (info/warn) vs stderr (error) so
 * ECS/CloudWatch severity stays meaningful.
 *
 * SECURITY: callers must never pass secret material as fields - auth
 * state, KMS plaintext/ciphertext, and full pairing codes are excluded
 * by convention, not redacted here, so keep them out of `fields`.
 */
export type LogLevel = 'info' | 'warn' | 'error';

export interface Logger {
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
  /** Returns a logger that merges these fields into every line. */
  child(fields: Record<string, unknown>): Logger;
}

// Injectable sink so tests capture lines without touching real console.
export type LogSink = (level: LogLevel, line: string) => void;

const defaultSink: LogSink = (level, line) => {
  if (level === 'error') console.error(line);
  else console.log(line);
};

function serializeError(value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  return value;
}

export function createLogger(base: Record<string, unknown> = {}, sink: LogSink = defaultSink): Logger {
  function emit(level: LogLevel, msg: string, fields?: Record<string, unknown>): void {
    const merged: Record<string, unknown> = { ...base, ...fields };
    // An `error` field is almost always an Error instance; flatten it so
    // the message/stack survive JSON.stringify (which otherwise drops them).
    if ('error' in merged) merged.error = serializeError(merged.error);
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      component: 'baileys-worker',
      msg,
      ...merged,
    });
    sink(level, line);
  }

  return {
    info: (msg, fields) => emit('info', msg, fields),
    warn: (msg, fields) => emit('warn', msg, fields),
    error: (msg, fields) => emit('error', msg, fields),
    child: (fields) => createLogger({ ...base, ...fields }, sink),
  };
}
