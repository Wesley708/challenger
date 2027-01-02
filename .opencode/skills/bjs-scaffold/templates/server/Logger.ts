type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

const LEVEL_RANK: Record<LogLevel, number> = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
const minLevel: LogLevel = (process.env['LOG_LEVEL'] as LogLevel | undefined) ?? 'INFO';

function log(level: LogLevel, module: string, msg: string, extra?: unknown): void {
  if (LEVEL_RANK[level] < LEVEL_RANK[minLevel]) return;
  const line = `[${new Date().toISOString()}] [${level}] [${module}] ${msg}`;
  if (extra !== undefined) {
    (level === 'ERROR' ? console.error : console.log)(line, extra);
  } else {
    (level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log)(line);
  }
}

// Server-side mirror of src/core/Logger.ts's shape — see
// bjs-reference/reference/swe-principles/logging.md's "Server-side variant".
export const ServerLogger = {
  debug: (module: string, msg: string, extra?: unknown) => log('DEBUG', module, msg, extra),
  info:  (module: string, msg: string, extra?: unknown) => log('INFO',  module, msg, extra),
  warn:  (module: string, msg: string, extra?: unknown) => log('WARN',  module, msg, extra),
  error: (module: string, msg: string, extra?: unknown) => log('ERROR', module, msg, extra),
};
