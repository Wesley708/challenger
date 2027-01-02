import { useEffect, useRef, type RefObject } from 'react';

/**
 * Navegação compartilhada de menus (teclado + gamepad opcional).
 *
 * - `↑/↓/←/→`: move o foco para o próximo/anterior controle focável dentro de `rootRef`
 *   (ordem DOM, com wrap). Ignora inputs/selects/textareas/contenteditable e quando um
 *   modal do design system (`.ui-modal-layer`) está aberto.
 * - `Enter`/`Espaço`: nunca são interceptados quando um botão/link está focado.
 * - `Esc`: chama `onEscape`.
 * - Gamepad (P1): D-pad/eixo esquerdo movem o foco; A clica no foco; B chama `onEscape`.
 */

export interface MenuNavigationOptions {
  enabled?: boolean;
  onEscape?: () => void;
  /** Habilita o polling de gamepad (padrão `true`; só age se houver gamepad conectado). */
  gamepad?: boolean;
  /**
   * Mantém o foco preso dentro de `rootRef` (Tab/Shift+Tab). Útil em modais/telas de pausa.
   * Padrão `false` para não interferir no portal de modais (`GameModal`) nem no foco nativo.
   */
  trapFocus?: boolean;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function isModalOpen(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('.ui-modal-layer'));
}

function isNativeControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

function isHiddenByAncestor(el: HTMLElement): boolean {
  if (el.hasAttribute('hidden')) return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return true;
  return false;
}

export function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute('disabled') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      el.tabIndex >= 0 &&
      el.getClientRects().length > 0 &&
      !isHiddenByAncestor(el),
  );
}

function focusElement(el: HTMLElement): void {
  el.focus({ preventScroll: true });
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } catch {
    // ignore ambientes sem scrollIntoView completo
  }
}

function moveFocus(root: HTMLElement, direction: 1 | -1): boolean {
  const list = getFocusableElements(root);
  if (list.length === 0) return false;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const currentIndex = active ? list.indexOf(active) : -1;
  let nextIndex: number;
  if (currentIndex < 0) {
    nextIndex = direction === 1 ? 0 : list.length - 1;
  } else {
    nextIndex = (currentIndex + direction + list.length) % list.length;
  }
  const next = list[nextIndex];
  if (!next) return false;
  focusElement(next);
  return true;
}

export function useMenuNavigation(
  rootRef: RefObject<HTMLElement | null>,
  options: MenuNavigationOptions,
): void {
  const { enabled = true, onEscape, gamepad = true, trapFocus = false } = options;
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === 'undefined') return;

    const root = () => rootRef.current;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      // Um GameModal aberto é dono do teclado (Esc/Tab/foco).
      if (isModalOpen()) return;
      const container = root();
      if (!container) return;

      if (event.key === 'Escape') {
        // Painéis flutuantes de DEV (dirigibilidade/NPC) são donos do Esc primeiro:
        // o App fecha o overlay e o menu não deve navegar para a Home.
        if (document.querySelector('aside[aria-label^="Configurações"]')) return;
        if (onEscapeRef.current) {
          event.preventDefault();
          onEscapeRef.current();
        }
        return;
      }

      if (isNativeControl(event.target) || isNativeControl(document.activeElement)) return;

      if (event.key === 'Tab') {
        if (!trapFocus) return;
        const list = getFocusableElements(container);
        if (list.length === 0) {
          event.preventDefault();
          return;
        }
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const first = list[0];
        const last = list[list.length - 1];
        if (!active || !container.contains(active)) {
          event.preventDefault();
          focusElement(event.shiftKey ? last : first);
          return;
        }
        if (event.shiftKey && active === first) {
          event.preventDefault();
          focusElement(last);
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          focusElement(first);
        }
        return;
      }

      // Enter/Espaço nunca são interceptados: o botão/link focado recebe o clique nativo.
      let direction: 1 | -1 | null = null;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') direction = 1;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') direction = -1;
      if (direction === null) return;
      // Deixa sliders/inputs nativos tratarem setas.
      if (event.target instanceof HTMLInputElement) return;
      if (moveFocus(container, direction)) {
        event.preventDefault();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled, trapFocus, rootRef]);

  // Gamepad opcional (polling via rAF somente quando habilitado).
  useEffect(() => {
    if (!enabled || !gamepad) return;
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    if (typeof navigator.getGamepads !== 'function') return;

    let rafId = 0;
    let prevButtons: boolean[] = [];
    let prevAxisX = 0;
    let prevAxisY = 0;
    let prevTime = 0;

    const readPads = (): (Gamepad | null)[] => {
      try {
        return Array.from(navigator.getGamepads());
      } catch {
        return [];
      }
    };

    const tick = (time: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (time - prevTime < 16) return;
      prevTime = time;
      if (isModalOpen()) {
        prevButtons = [];
        return;
      }
      const pad = readPads().find((p): p is Gamepad => Boolean(p && p.connected));
      if (!pad) {
        prevButtons = [];
        return;
      }
      const container = rootRef.current;
      if (!container) return;

      const pressed = (index: number) => {
        const button = pad.buttons[index];
        return Boolean(button && (button.pressed || button.value > 0.5));
      };
      const edge = (index: number) => {
        const now = pressed(index);
        const was = Boolean(prevButtons[index]);
        prevButtons[index] = now;
        return now && !was;
      };

      const dpadUp = edge(12);
      const dpadDown = edge(13);
      const dpadLeft = edge(14);
      const dpadRight = edge(15);
      const aButton = edge(0);
      const bButton = edge(1);

      const axisX = pad.axes[0] ?? 0;
      const axisY = pad.axes[1] ?? 0;
      const axisThreshold = 0.5;
      const axisLeft = axisX < -axisThreshold && prevAxisX >= -axisThreshold;
      const axisRight = axisX > axisThreshold && prevAxisX <= axisThreshold;
      const axisUp = axisY < -axisThreshold && prevAxisY >= -axisThreshold;
      const axisDown = axisY > axisThreshold && prevAxisY <= axisThreshold;
      prevAxisX = axisX;
      prevAxisY = axisY;

      if (dpadDown || dpadRight || axisDown || axisRight) {
        moveFocus(container, 1);
      } else if (dpadUp || dpadLeft || axisUp || axisLeft) {
        moveFocus(container, -1);
      }

      if (aButton) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && container.contains(active)) {
          if (active instanceof HTMLButtonElement || active instanceof HTMLAnchorElement) {
            active.click();
          } else {
            active.click();
          }
        }
      }
      if (bButton && onEscapeRef.current) {
        onEscapeRef.current();
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [enabled, gamepad, rootRef]);
}

export default useMenuNavigation;
