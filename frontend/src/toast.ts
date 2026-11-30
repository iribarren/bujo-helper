// Toasts: short notes at the bottom centre of the window, e.g. "12 covers
// saved" after a download, with a badge for their tone and optional text
// buttons (Open folder, Undo).
//
// They live in one polite status region, newest last, at most MAX_TOASTS
// (the oldest goes first). Each closes by itself after its timeout, which
// stops while the pointer is over it or focus is inside it and counts the
// time left once both have gone; its close button and Escape (with focus
// inside a toast: the newest closes) close it sooner. Closing the toast
// that holds focus gives focus back to where it came from.

import {t} from './i18n';
import {icon, type IconName} from './icons';

export type ToastTone = 'ok' | 'info' | 'error';

export interface ToastAction {
    label: string;
    // Called on a click; the toast then closes.
    run: () => void;
}

export interface ToastOptions {
    message: string;
    // A second, softer line; none when empty.
    detail?: string;
    actions?: ToastAction[];
    // The badge: a check (ok, the default), an "i" (info) or a "!" (error).
    tone?: ToastTone;
    // How long it shows in ms, DEFAULT_TIMEOUT by default; 0 or less keeps
    // it until it is closed.
    timeoutMs?: number;
}

export interface Toast {
    element: HTMLElement;
    dismiss: () => void;
}

export const MAX_TOASTS = 3;
export const DEFAULT_TIMEOUT = 6000;

const BADGES: Record<ToastTone, IconName> = {ok: 'check', info: 'info', error: 'alert'};

// The open toasts' dismiss functions, oldest first.
const open = new Map<HTMLElement, () => void>();
// Where focus was before it moved into the stack, to give it back.
let returnFocus: HTMLElement | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
}

// stackElement is the toasts' live region, made on first use (and again if
// the page was replaced).
function stackElement(): HTMLElement {
    let stack = document.querySelector<HTMLElement>('body > .toast-stack');
    if (stack) return stack;
    open.clear();
    stack = el('div', 'toast-stack');
    stack.setAttribute('role', 'status');
    stack.setAttribute('aria-live', 'polite');
    // Only the new toast is read, not the ones already shown.
    stack.setAttribute('aria-atomic', 'false');
    stack.setAttribute('aria-relevant', 'additions');
    stack.addEventListener('focusin', (e) => {
        const from = e.relatedTarget;
        if (from instanceof HTMLElement && !stack!.contains(from)) returnFocus = from;
    });
    stack.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const newest = Array.from(open.keys()).pop();
        if (!newest) return;
        // Escape is the toast's, not the page's (it does not also stop a
        // download).
        e.preventDefault();
        e.stopPropagation();
        open.get(newest)?.();
    });
    document.body.append(stack);
    return stack;
}

export function showToast(options: ToastOptions): Toast {
    const stack = stackElement();
    const tone = options.tone ?? 'ok';
    const toast = el('div', `toast toast-${tone}`);
    const badge = el('span', 'toast-badge');
    badge.setAttribute('aria-hidden', 'true');
    badge.append(icon(BADGES[tone], 18));
    const body = el('div', 'toast-body');
    body.append(el('strong', 'toast-message', options.message));
    if (options.detail) body.append(el('span', 'toast-detail', options.detail));
    toast.append(badge, body);
    for (const action of options.actions ?? []) {
        const button = el('button', 'toast-action', action.label);
        button.type = 'button';
        button.addEventListener('click', () => {
            action.run();
            dismiss();
        });
        toast.append(button);
    }
    const close = el('button', 'toast-close');
    close.type = 'button';
    close.setAttribute('aria-label', t('app.dismiss'));
    close.title = t('app.dismiss');
    close.append(icon('close', 16));
    close.addEventListener('click', () => dismiss());
    toast.append(close);

    // The timeout: the time left, counted only while neither the pointer
    // nor focus is on the toast.
    const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT;
    let left = timeout;
    let since = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hovered = false;
    let focused = false;

    function pause() {
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
        left -= Date.now() - since;
    }

    function resume() {
        if (timeout <= 0 || hovered || focused || timer !== undefined || !toast.isConnected) return;
        since = Date.now();
        timer = setTimeout(dismiss, Math.max(0, left));
    }

    function dismiss() {
        clearTimeout(timer);
        timer = undefined;
        if (!open.delete(toast)) return;
        const hadFocus = toast.contains(document.activeElement);
        toast.remove();
        if (!hadFocus) return;
        const newest = Array.from(open.keys()).pop();
        const next = newest?.querySelector<HTMLElement>('.toast-close') ?? (returnFocus?.isConnected ? returnFocus : null);
        if (!newest) returnFocus = null;
        next?.focus();
    }

    toast.addEventListener('pointerenter', () => {
        hovered = true;
        pause();
    });
    toast.addEventListener('pointerleave', () => {
        hovered = false;
        resume();
    });
    toast.addEventListener('focusin', () => {
        focused = true;
        pause();
    });
    toast.addEventListener('focusout', (e) => {
        if (e.relatedTarget instanceof Node && toast.contains(e.relatedTarget)) return;
        focused = false;
        resume();
    });

    while (open.size >= MAX_TOASTS) {
        const oldest = open.keys().next().value;
        if (oldest) open.get(oldest)?.();
    }
    open.set(toast, dismiss);
    stack.append(toast);
    resume();
    return {element: toast, dismiss};
}

// clearToasts closes every toast at once (for tests and page resets).
export function clearToasts(): void {
    for (const dismiss of Array.from(open.values())) dismiss();
}
