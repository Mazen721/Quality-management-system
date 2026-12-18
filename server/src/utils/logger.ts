type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_RE =
  /password|passwd|secret|authorization|cookie|setcookie|apikey|api_key|privatekey|private_key|smtppass|credential/i;

function resolveLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL?.trim().toLowerCase();
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') {
    return raw;
  }
  return 'info';
}

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, '');
  if (normalized === 'tokenversion') return false;
  if (
    normalized === 'token' ||
    normalized.endsWith('token') ||
    normalized.endsWith('tokenhash')
  ) {
    return true;
  }
  return SENSITIVE_KEY_RE.test(normalized);
}

function redactString(value: string): string {
  return value
    .replace(
      /(mongodb(?:\+srv)?:\/\/)([^@\s/]+)@/gi,
      '$1[REDACTED]@',
    )
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]');
}

function redactValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      ...(process.env.NODE_ENV === 'production'
        ? {}
        : { stack: value.stack ? redactString(value.stack) : undefined }),
    };
  }
  if (depth > 5) return '[TRUNCATED]';
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((entry) => redactValue(entry, depth + 1, seen));
  }
  if (typeof (value as { toHexString?: unknown }).toHexString === 'function') {
    return (value as { toHexString: () => string }).toHexString();
  }
  const obj = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(obj)) {
    output[key] = isSensitiveKey(key)
      ? '[REDACTED]'
      : redactValue(entry, depth + 1, seen);
  }
  return output;
}

function writeLog(
  level: LogLevel,
  message: string,
  context?: Record<string, unknown>,
): void {
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[resolveLevel()]) {
    return;
  }
  const payload: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    message,
  };
  if (context) {
    const redacted = redactValue(context);
    if (redacted && typeof redacted === 'object' && !Array.isArray(redacted)) {
      Object.assign(payload, redacted as Record<string, unknown>);
    } else {
      payload.context = redacted;
    }
  }
  let line: string;
  try {
    line = JSON.stringify(payload);
  } catch {
    line = JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      message: redactString(message),
    });
  }
  if (level === 'error' || level === 'warn') {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

export const logger = {
  debug(message: string, context?: Record<string, unknown>): void {
    writeLog('debug', message, context);
  },
  info(message: string, context?: Record<string, unknown>): void {
    writeLog('info', message, context);
  },
  warn(message: string, context?: Record<string, unknown>): void {
    writeLog('warn', message, context);
  },
  error(message: string, context?: Record<string, unknown>): void {
    writeLog('error', message, context);
  },
};
