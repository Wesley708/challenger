# Structured Logging Pattern

One of the few near-unconditional recommendations in this skillkit (see `architecture-principles.md`) — cheap to set up, useful from the very first debugging session onward.

## Shape

A small static `Logger` class, not a library dependency:

```ts
export enum LogLevel { DEBUG, INFO, WARN, ERROR }

export class Logger {
  private static minLevel = LogLevel.INFO;
  private static enabledModules: Set<string> | null = null; // null = all modules
  private static history: string[] = [];
  private static readonly HISTORY_CAP = 1000;

  static configure(opts: { minLevel?: LogLevel; enabledModules?: string[]; outputToConsole?: boolean }) { /* ... */ }
  static debug(module: string, ...args: unknown[]) { Logger.log(LogLevel.DEBUG, module, args); }
  static info(module: string, ...args: unknown[]) { Logger.log(LogLevel.INFO, module, args); }
  static warn(module: string, ...args: unknown[]) { Logger.log(LogLevel.WARN, module, args); }
  static error(module: string, ...args: unknown[]) { Logger.log(LogLevel.ERROR, module, args); }

  private static log(level: LogLevel, module: string, args: unknown[]) {
    if (level < Logger.minLevel) return;
    if (Logger.enabledModules && !Logger.enabledModules.has(module)) return;
    const line = `[${LogLevel[level]}] [${module}] ${args.map(String).join(" ")}`;
    Logger.history.push(line);
    if (Logger.history.length > Logger.HISTORY_CAP) Logger.history.shift();
    console.log(line); // toggle via configure({ outputToConsole: false }) if needed
  }
}
```

Usage: `Logger.info("EngineManager", "WebGPU not supported, falling back to WebGL2")` — the module tag as the **first argument, every call site**, is what makes `enabledModules` filtering useful later ("show me only what `PhysicsSystem` logged while I debug this").

## Why static, not dependency-injected

A logger is cross-cutting infrastructure used from every layer (`core`, `game`, `render`, `scenes`, `ui`, ...) — threading it through constructors everywhere adds ceremony without benefit. This is a deliberate, justified exception to "avoid singletons," not an oversight.

## Capped history buffer

Keeping the last N log lines in memory (not just printing to console) makes them inspectable from a runtime error-reporting UI or a debug overlay without needing devtools open — cheap insurance for issues a user hits that you can't reproduce locally.

## Server-side variant

If the project has a companion Node/Express component (`--backend express`, see `../project-structure/server-structure.md`), mirror the same shape server-side (level via `LOG_LEVEL` env var instead of a runtime `.configure()` call) rather than pulling in a logging framework for what's still fundamentally leveled, tagged console output.
