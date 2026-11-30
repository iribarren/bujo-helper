// Keyboard shortcuts of a tab's main button, like Ctrl/Cmd+P for Save PDF
// on Print covers (and Make pages). The button shows the shortcut as a
// tooltip chip through its data-shortcut attribute (tooltip.ts).

export interface SaveShortcut {
    // The tab (#app's data-tab) the shortcut works on, e.g. "print".
    tab: string;
    // The button the shortcut clicks, when it is enabled and shown.
    button: HTMLButtonElement;
    // The tab shown now.
    currentTab: () => string;
    // The key, with Ctrl (Cmd on a Mac); "p" when unset.
    key?: string;
}

// busyElsewhere reports whether something else has the keyboard: an open
// dialog (Settings), the open lettering font picker, or a toast with focus.
function busyElsewhere(): boolean {
    if (document.querySelector('dialog[open], .font-picker-button[aria-expanded="true"]')) return true;
    return document.activeElement?.closest('.toast-stack') != null;
}

// bindSaveShortcut makes Ctrl/Cmd+key click shortcut.button while its tab
// shows. On that tab the key never reaches the webview (Ctrl+P would open
// its print dialog), but it clicks only an enabled, shown button while
// nothing else has the keyboard. A key another listener took is left
// alone, as is the key on another tab. It returns a function that removes
// the listener.
export function bindSaveShortcut(shortcut: SaveShortcut): () => void {
    const key = (shortcut.key ?? 'p').toLowerCase();
    const onKey = (e: KeyboardEvent) => {
        if (e.key.toLowerCase() !== key || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
        if (e.defaultPrevented || shortcut.currentTab() !== shortcut.tab) return;
        e.preventDefault();
        if (busyElsewhere() || shortcut.button.disabled || shortcut.button.hidden) return;
        shortcut.button.click();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
}
