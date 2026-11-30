import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {useLanguage} from './language';
import {clearToasts, DEFAULT_TIMEOUT, MAX_TOASTS, showToast} from './toast';

const stack = () => document.querySelector<HTMLElement>('.toast-stack');
const toasts = () => Array.from(document.querySelectorAll<HTMLElement>('.toast'));

describe('toasts', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(async () => {
        clearToasts();
        vi.useRealTimers();
        await useLanguage('en');
    });

    it('show a message and a detail in a polite status region at the bottom', () => {
        showToast({message: '3 covers saved', detail: 'to Books · 1 had no match'});
        const region = stack();
        expect(region?.parentElement).toBe(document.body);
        expect(region?.getAttribute('role')).toBe('status');
        expect(region?.getAttribute('aria-live')).toBe('polite');
        const [toast] = toasts();
        expect(toast.querySelector('.toast-message')?.textContent).toBe('3 covers saved');
        expect(toast.querySelector('.toast-detail')?.textContent).toBe('to Books · 1 had no match');
    });

    it('leave out an empty detail', () => {
        showToast({message: 'Example added'});
        expect(toasts()[0].querySelector('.toast-detail')).toBeNull();
    });

    it('draw a hidden badge for the tone, ok by default', () => {
        showToast({message: 'a'});
        showToast({message: 'b', tone: 'info'});
        showToast({message: 'c', tone: 'error'});
        expect(toasts().map((toast) => toast.className)).toEqual(['toast toast-ok', 'toast toast-info', 'toast toast-error']);
        for (const toast of toasts()) {
            const badge = toast.querySelector('.toast-badge');
            expect(badge?.getAttribute('aria-hidden')).toBe('true');
            expect(badge?.querySelector('svg.icon')).not.toBeNull();
        }
    });

    it('run an action and close', () => {
        const run = vi.fn();
        showToast({message: 'Saved', actions: [{label: 'Open folder', run}]});
        const action = toasts()[0].querySelector<HTMLButtonElement>('.toast-action');
        expect(action?.textContent).toBe('Open folder');
        expect(action?.type).toBe('button');
        action?.click();
        expect(run).toHaveBeenCalledTimes(1);
        expect(toasts()).toHaveLength(0);
    });

    it('close with a named close button that has a tooltip, in the current language', async () => {
        await useLanguage('es');
        const toast = showToast({message: 'Saved'});
        const close = toast.element.querySelector<HTMLButtonElement>('.toast-close');
        expect(close?.getAttribute('aria-label')).toBe('Cerrar');
        expect(close?.title).toBe('Cerrar');
        expect(close?.querySelector('svg.icon')).not.toBeNull();
        close?.click();
        expect(toast.element.isConnected).toBe(false);
    });

    it('close by themselves after about six seconds, or after their own timeout', () => {
        expect(DEFAULT_TIMEOUT).toBe(6000);
        showToast({message: 'a'});
        showToast({message: 'b', timeoutMs: 1000});
        vi.advanceTimersByTime(1000);
        expect(toasts().map((toast) => toast.textContent)).toEqual([expect.stringContaining('a')]);
        vi.advanceTimersByTime(4999);
        expect(toasts()).toHaveLength(1);
        vi.advanceTimersByTime(1);
        expect(toasts()).toHaveLength(0);
    });

    it('stay while the pointer is over them, counting the time left once it leaves', () => {
        const toast = showToast({message: 'a', timeoutMs: 1000});
        vi.advanceTimersByTime(600);
        toast.element.dispatchEvent(new Event('pointerenter'));
        vi.advanceTimersByTime(5000);
        expect(toast.element.isConnected).toBe(true);
        toast.element.dispatchEvent(new Event('pointerleave'));
        vi.advanceTimersByTime(399);
        expect(toast.element.isConnected).toBe(true);
        vi.advanceTimersByTime(1);
        expect(toast.element.isConnected).toBe(false);
    });

    it('stay while focus is inside them', () => {
        const toast = showToast({message: 'a', timeoutMs: 1000, actions: [{label: 'Undo', run: () => undefined}]});
        toast.element.querySelector<HTMLButtonElement>('.toast-action')?.focus();
        vi.advanceTimersByTime(5000);
        expect(toast.element.isConnected).toBe(true);
        toast.element.querySelector<HTMLButtonElement>('.toast-close')?.focus();
        vi.advanceTimersByTime(5000);
        expect(toast.element.isConnected).toBe(true);
        (document.activeElement as HTMLElement).blur();
        vi.advanceTimersByTime(1000);
        expect(toast.element.isConnected).toBe(false);
    });

    it('can stay until closed', () => {
        const toast = showToast({message: 'a', timeoutMs: 0});
        vi.advanceTimersByTime(60_000);
        expect(toast.element.isConnected).toBe(true);
        toast.dismiss();
        expect(toast.element.isConnected).toBe(false);
    });

    it(`keep at most ${MAX_TOASTS}, dropping the oldest`, () => {
        expect(MAX_TOASTS).toBe(3);
        for (const message of ['1', '2', '3', '4']) showToast({message});
        expect(toasts().map((toast) => toast.querySelector('.toast-message')?.textContent)).toEqual(['2', '3', '4']);
    });

    it('close the newest with Escape while focus is inside one, giving focus back', () => {
        const outside = document.createElement('button');
        document.body.append(outside);
        outside.focus();
        const older = showToast({message: 'older', timeoutMs: 0});
        const newer = showToast({message: 'newer', timeoutMs: 0});
        const close = older.element.querySelector<HTMLButtonElement>('.toast-close')!;
        close.focus();
        close.dispatchEvent(new FocusEvent('focusin', {bubbles: true, relatedTarget: outside}));
        const key = new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true});
        close.dispatchEvent(key);
        expect(newer.element.isConnected).toBe(false);
        expect(older.element.isConnected).toBe(true);
        expect(key.defaultPrevented).toBe(true);
        close.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        expect(older.element.isConnected).toBe(false);
        expect(document.activeElement).toBe(outside);
        outside.remove();
    });

    it('ignore Escape when focus is elsewhere', () => {
        const toast = showToast({message: 'a', timeoutMs: 0});
        document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        expect(toast.element.isConnected).toBe(true);
    });

    it('come back after the page is replaced', () => {
        showToast({message: 'a', timeoutMs: 0});
        document.body.innerHTML = '';
        showToast({message: 'b', timeoutMs: 0});
        expect(stack()?.isConnected).toBe(true);
        expect(toasts()).toHaveLength(1);
    });
});
