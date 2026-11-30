import {afterEach, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {bindSaveShortcut} from './shortcuts';
import {clearToasts, showToast} from './toast';

describe('bindSaveShortcut', () => {
    let tab: string;
    let button: HTMLButtonElement;
    let click: Mock<() => void>;
    let unbind: () => void;

    beforeEach(() => {
        document.body.innerHTML = '<button id="save" type="button">Save PDF</button>'
            + '<div class="font-picker"><button class="font-picker-button" aria-expanded="false"></button></div>'
            + '<dialog id="dialog"><button id="inside">x</button></dialog>';
        tab = 'print';
        button = document.getElementById('save') as HTMLButtonElement;
        click = vi.fn<() => void>();
        button.addEventListener('click', click);
        unbind = bindSaveShortcut({tab: 'print', button, currentTab: () => tab});
    });

    afterEach(() => {
        unbind();
        clearToasts();
    });

    function press(init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
        const event = new KeyboardEvent('keydown', {key: 'p', ctrlKey: true, bubbles: true, cancelable: true, ...init});
        target.dispatchEvent(event);
        return event;
    }

    it('clicks the button with Ctrl+P on its tab, keeping the webview print dialog away', () => {
        const event = press();
        expect(click).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(true);
    });

    it('takes Cmd+P and a capital P too', () => {
        press({ctrlKey: false, metaKey: true});
        press({key: 'P'});
        expect(click).toHaveBeenCalledTimes(2);
    });

    it('ignores other keys and other modifiers', () => {
        press({key: 'o'});
        press({ctrlKey: false});
        press({shiftKey: true});
        press({altKey: true});
        expect(click).not.toHaveBeenCalled();
    });

    it('does not click a disabled button, but still keeps the print dialog away on its tab', () => {
        button.disabled = true;
        const event = press();
        expect(click).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(true);
    });

    it('does nothing on another tab', () => {
        tab = 'download';
        const event = press();
        expect(click).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it('does nothing for a key another handler took', () => {
        document.body.addEventListener('keydown', (e) => e.preventDefault(), {once: true});
        press();
        expect(click).not.toHaveBeenCalled();
    });

    it('does not click while a dialog is open', () => {
        const dialog = document.getElementById('dialog') as HTMLDialogElement;
        dialog.setAttribute('open', '');
        press({}, document.getElementById('inside')!);
        dialog.removeAttribute('open');
        expect(click).not.toHaveBeenCalled();
    });

    it('does not click while the lettering font picker is open', () => {
        const picker = document.querySelector('.font-picker-button')!;
        picker.setAttribute('aria-expanded', 'true');
        press();
        picker.setAttribute('aria-expanded', 'false');
        expect(click).not.toHaveBeenCalled();
    });

    it('does not click from inside a toast', () => {
        const toast = showToast({message: 'Saved', timeoutMs: 0});
        const close = toast.element.querySelector<HTMLButtonElement>('.toast-close')!;
        close.focus();
        press({}, close);
        expect(click).not.toHaveBeenCalled();
    });

    it('stops listening once unbound', () => {
        unbind();
        press();
        expect(click).not.toHaveBeenCalled();
    });
});
