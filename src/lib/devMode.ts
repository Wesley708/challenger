/**
 * Gate de desenvolvimento da UI (não confundir com `import.meta.env.DEV`).
 *
 * Modo DEV = `?dev=1` na URL OU `sessionStorage['classic_racing_dev_mode'] === '1'`.
 * É usado apenas para exibir/ocultar UI de desenvolvimento (DevPanel, FPS opcional,
 * presets de IA, tuning, hora do dia). `import.meta.env.DEV` continua controlando
 * somente `window.__classicRacing` (métodos debug) e `?finishTest`.
 */

export const DEV_MODE_STORAGE_KEY = 'classic_racing_dev_mode';
export const DEV_MODE_QUERY_PARAM = 'dev';

/** `true` quando a URL atual traz `?dev=1` (ou `?dev=true`). */
export function hasDevQueryParam(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const value = new URLSearchParams(window.location.search).get(DEV_MODE_QUERY_PARAM);
    return value === '1' || value === 'true';
  } catch {
    return false;
  }
}

/** `true` quando a sessão gravou o modo DEV como ligado. */
export function hasStoredDevMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(DEV_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Estado inicial do modo DEV: query `?dev=1` ou sessão. */
export function isDevRequested(): boolean {
  return hasDevQueryParam() || hasStoredDevMode();
}

/** Alias público para leitura do modo DEV. */
export function isDevMode(): boolean {
  return isDevRequested();
}

/** Persiste a escolha do usuário na sessão (`'1'` ligado, `'0'` desligado). */
export function persistDevMode(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DEV_MODE_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // sessionStorage indisponível (modo privado/restrito): mantém só o estado em memória.
  }
}

/** Marca o documento para estilos/QA (`data-dev-mode="1"`). */
export function applyDevModeDocumentFlag(enabled: boolean): void {
  if (typeof document === 'undefined') return;
  try {
    if (enabled) {
      document.documentElement.dataset.devMode = '1';
    } else {
      delete document.documentElement.dataset.devMode;
    }
  } catch {
    // ignore
  }
}
