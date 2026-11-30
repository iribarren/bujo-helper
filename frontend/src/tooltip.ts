// Custom tooltips: one bubble for the whole page in place of the native
// title tooltip, shortcut keycaps, and the "?" info dots beside labels.
//
// Any element with a title, a data-tooltip or a data-shortcut gets the
// bubble: after a short hover, at once on keyboard focus, or on a click of
// an info dot. While it shows, the element's title moves into data-tooltip
// (so the native tooltip does not show too) and its aria-describedby points
// at the bubble; both come back when it hides. Code keeps setting .title as
// before: the next show reads it again.
//
// Disabled controls show their tips like any other: WebKitGTK (2.52) and
// Chromium (138) send pointer and mouse over/move/down/up events to a
// disabled button itself and only hold back mousedown, mouseup and click,
// which reach no ancestor either. They must not be made click-through
// (pointer-events: none): the click would land on the parent and run its
// handler. A click on a parent at a disabled child with a tip, which only
// such a click-through child lets happen, is swallowed (see
// disabledChildAt).

import {onLangChange, t, type MessageKey} from './i18n';

export interface TooltipOptions {
    // Whether to show ⌘ for Ctrl; by default, whether this is a Mac.
    mac?: boolean;
    // The hover delay in ms.
    delay?: number;
}

export interface Tooltips {
    // The bubble, a role="tooltip" element.
    bubble: HTMLElement;
    hide: () => void;
    // Removes the listeners and the bubble (for tests).
    destroy: () => void;
}

// The elements with a tip.
const TARGETS = '[title], [data-tooltip], [data-shortcut]';
// The gap between the element and the bubble, the viewport margin, and the
// arrow's distance from the bubble's rounded corners.
const GAP = 10;
const MARGIN = 8;
const ARROW_INSET = 14;

let nextId = 0;

// isMacPlatform reports whether nav is a Mac's navigator.
export function isMacPlatform(nav: {platform?: string; userAgentData?: {platform?: string}} = navigator): boolean {
    const platform = nav.userAgentData?.platform || nav.platform || '';
    return /mac/i.test(platform);
}

// shortcutKeys are the keycaps of a shortcut such as "Ctrl+Enter", ⌘ for
// Ctrl on a Mac.
export function shortcutKeys(shortcut: string, mac: boolean): string[] {
    return shortcut.split('+').map((k) => k.trim()).filter(Boolean).map((k) => (mac && k === 'Ctrl' ? '⌘' : k));
}

// tipOf is the text of node's tip: its title, else its data-tooltip.
function tipOf(node: HTMLElement): string {
    return (node.getAttribute('title') ?? node.dataset.tooltip ?? '').trim();
}

// nameOf is roughly node's accessible name: its aria-label, its
// aria-labelledby texts, its labels' text, else its text.
function nameOf(node: HTMLElement): string {
    const label = node.getAttribute('aria-label');
    if (label) return label.trim();
    const ids = node.getAttribute('aria-labelledby');
    if (ids) {
        return ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ').trim();
    }
    const labels = (node as HTMLInputElement).labels;
    if (labels && labels.length > 0) return Array.from(labels, (l) => l.textContent?.trim() ?? '').join(' ');
    return node.textContent?.trim() ?? '';
}

// dotOf is the info dot the event happened on, if any.
function dotOf(e: Event): HTMLElement | null {
    return e.target instanceof Element ? e.target.closest<HTMLElement>('.info-dot') : null;
}

// disabledChildAt is the disabled child of parent with a tip under the
// point, if any: a click there passed through it.
function disabledChildAt(parent: Element, x: number, y: number): HTMLElement | null {
    for (const child of Array.from(parent.children)) {
        if (!(child instanceof HTMLElement) || !child.matches(':disabled') || !child.matches(TARGETS)) continue;
        const r = child.getBoundingClientRect();
        if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return child;
    }
    return null;
}

export function initTooltips(root: Document | HTMLElement, options: TooltipOptions = {}): Tooltips {
    const mac = options.mac ?? isMacPlatform();
    const delay = options.delay ?? 300;
    const doc = root instanceof Document ? root : root.ownerDocument;

    const bubble = doc.createElement('div');
    bubble.id = `tooltip-${++nextId}`;
    bubble.className = 'tooltip';
    bubble.setAttribute('role', 'tooltip');
    const textNode = doc.createElement('span');
    textNode.className = 'tooltip-text';
    bubble.append(textNode);
    doc.body.append(bubble);

    // The element whose tip shows, the one the pointer is over, the one
    // waiting for the hover delay, and the one whose title stays moved
    // until the pointer leaves it.
    let current: HTMLElement | null = null;
    // Any element, an icon's SVG too: what matters is whether it sits in
    // the element whose title moved.
    let hovered: Element | null = null;
    let pending: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let moved: HTMLElement | null = null;
    // The aria-describedby current had before, null for none.
    let describedBy: string | null = null;
    // Whether the last input was the keyboard (focus-visible).
    let keyboard = false;

    // restoreTitle puts back the title moved from node, unless code set a
    // new one meanwhile.
    function restoreTitle(node: HTMLElement) {
        if (node.dataset.tooltipMoved === undefined) return;
        if (!node.hasAttribute('title')) node.setAttribute('title', node.dataset.tooltip ?? '');
        delete node.dataset.tooltip;
        delete node.dataset.tooltipMoved;
        if (moved === node) moved = null;
    }

    function cancelPending() {
        clearTimeout(timer);
        pending = null;
    }

    function hide() {
        cancelPending();
        const node = current;
        if (!node) return;
        current = null;
        bubble.classList.remove('show');
        if (describedBy === null) node.removeAttribute('aria-describedby');
        else node.setAttribute('aria-describedby', describedBy);
        // The native tooltip would show if the title came back under the
        // pointer, so it waits until the pointer leaves.
        if (hovered && node.contains(hovered)) moved = node;
        else restoreTitle(node);
    }

    function position(node: HTMLElement) {
        const r = node.getBoundingClientRect();
        const b = bubble.getBoundingClientRect();
        const view = doc.defaultView ?? window;
        const centre = r.left + r.width / 2;
        let top = r.top - GAP - b.height;
        const below = top < MARGIN;
        if (below) top = r.bottom + GAP;
        top = Math.max(MARGIN, Math.min(top, view.innerHeight - MARGIN - b.height));
        const left = Math.max(MARGIN, Math.min(centre - b.width / 2, view.innerWidth - MARGIN - b.width));
        const arrow = Math.max(ARROW_INSET, Math.min(centre - left, b.width - ARROW_INSET));
        bubble.classList.toggle('below', below);
        bubble.style.left = `${Math.round(left)}px`;
        bubble.style.top = `${Math.round(top)}px`;
        bubble.style.setProperty('--tooltip-arrow', `${Math.round(arrow)}px`);
    }

    // shows reports whether node has a tip worth showing: text that does
    // not only repeat what it shows, or a shortcut.
    function shows(node: HTMLElement): boolean {
        if (node.dataset.shortcut) return true;
        const tip = tipOf(node);
        return tip !== '' && tip !== node.textContent?.trim();
    }

    function show(node: HTMLElement) {
        cancelPending();
        if (current === node) return;
        hide();
        if (!node.isConnected || !shows(node)) return;
        const tip = tipOf(node);
        if (node.hasAttribute('title')) {
            if (moved && moved !== node) restoreTitle(moved);
            node.dataset.tooltip = tip;
            node.dataset.tooltipMoved = '';
            node.removeAttribute('title');
        }
        if (moved === node) moved = null;
        textNode.textContent = tip;
        bubble.querySelectorAll('kbd').forEach((k) => k.remove());
        for (const keycap of shortcutKeys(node.dataset.shortcut ?? '', mac)) {
            const kbd = doc.createElement('kbd');
            kbd.textContent = keycap;
            bubble.append(kbd);
        }
        bubble.classList.toggle('shortcut-only', tip === '');
        // A modal dialog is in the top layer, above anything in the body.
        const parent = node.closest('dialog[open]') ?? doc.body;
        if (bubble.parentElement !== parent) parent.append(bubble);
        describedBy = node.getAttribute('aria-describedby');
        if (tip !== '' && tip !== nameOf(node)) {
            node.setAttribute('aria-describedby', describedBy ? `${describedBy} ${bubble.id}` : bubble.id);
        }
        current = node;
        position(node);
        bubble.classList.add('show');
    }

    // targetOf is the element with a tip at the pointer event, else null.
    function targetOf(e: Event): HTMLElement | null {
        const el = e.target;
        if (!(el instanceof Element)) return null;
        const found = el.closest<HTMLElement>(TARGETS);
        // An empty title hides the tips around it, as the native one does.
        if (found?.getAttribute('title') === '' && !found.dataset.shortcut) return null;
        return found;
    }

    function hoverOver(target: HTMLElement | null) {
        if (target === current || (target !== null && target === pending)) return;
        cancelPending();
        if (!target) {
            hide();
            return;
        }
        // Moving from one tip to the next shows it at once.
        if (current) {
            show(target);
            return;
        }
        pending = target;
        timer = setTimeout(() => {
            if (pending === target) show(target);
        }, delay);
    }

    const listeners: Array<[EventTarget, string, (e: Event) => void, boolean]> = [
        [root, 'pointerover', (e) => {
            hovered = e.target instanceof Element ? e.target : null;
            hoverOver(targetOf(e));
        }, false],
        [root, 'pointerout', (e) => {
            const to = (e as MouseEvent).relatedTarget;
            const from = e.target;
            const inside = (node: HTMLElement | null) => node !== null && to instanceof Node && node.contains(to);
            if (!inside(current) && !inside(pending)) {
                if (current && from instanceof Node && current.contains(from)) hide();
                if (pending && from instanceof Node && pending.contains(from)) cancelPending();
            }
            if (moved && !inside(moved)) restoreTitle(moved);
            if (!(to instanceof Element)) hovered = null;
        }, false],
        [root, 'pointerdown', (e) => {
            keyboard = false;
            if (!dotOf(e)) hide();
        }, true],
        [root, 'click', (e) => {
            const at = e as MouseEvent;
            if (e.target instanceof Element && disabledChildAt(e.target, at.clientX, at.clientY)) {
                // Through a disabled control: it is not the parent's click.
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            const dot = dotOf(e);
            if (dot) show(dot);
            else hide();
        }, true],
        [root, 'keydown', (e) => {
            keyboard = true;
            // Escape also closes a dialog: hide, and let it.
            if ((e as KeyboardEvent).key === 'Escape') hide();
        }, true],
        [root, 'focusin', (e) => {
            if (!keyboard || !(e.target instanceof HTMLElement)) return;
            const target = e.target.closest<HTMLElement>(TARGETS);
            if (target) show(target);
        }, false],
        [root, 'focusout', (e) => {
            if (current && e.target instanceof Node && current.contains(e.target)) hide();
        }, false],
        // A scroll moves the element away from its tip, except the one
        // that brings a focused element into view: that tip follows it.
        [root, 'scroll', () => {
            if (current && current === doc.activeElement) position(current);
            else hide();
        }, true],
        [doc.defaultView ?? window, 'blur', () => hide(), false],
    ];
    for (const [target, type, listener, capture] of listeners) target.addEventListener(type, listener, capture);
    const stopRelabel = onLangChange(() => relabelInfoDots(root));

    return {
        bubble,
        hide,
        destroy: () => {
            hide();
            for (const [target, type, listener, capture] of listeners) target.removeEventListener(type, listener, capture);
            stopRelabel();
            bubble.remove();
        },
    };
}

// aboutOf is the name of an info dot about the label with key.
function aboutOf(labelKey: string): string {
    return t('app.infoAbout', {label: t(labelKey as MessageKey)});
}

// infoDot is a "?" button whose tooltip is the hint tip, named after the
// label about (both message keys). CSS draws the "?", so the text of the
// label it sits in stays the caption.
export function infoDot(tip: MessageKey, about: MessageKey): HTMLButtonElement {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'info-dot';
    dot.dataset.i18nTitle = tip;
    dot.title = t(tip);
    dot.dataset.infoLabel = about;
    dot.setAttribute('aria-label', aboutOf(about));
    return dot;
}

// addInfoDot puts an info dot with the hint tip beside caption (a span with
// a data-i18n message key), the two wrapped in a .field-caption span. In a
// <label>, the label then points at its control by ID, and the control is
// labelled by the caption alone, so neither the click nor the name goes to
// the dot.
export function addInfoDot(caption: HTMLElement, tip: MessageKey): HTMLButtonElement {
    const dot = infoDot(tip, (caption.dataset.i18n ?? '') as MessageKey);
    const wrap = document.createElement('span');
    wrap.className = 'field-caption';
    caption.replaceWith(wrap);
    wrap.append(caption, dot);
    caption.dataset.infoDone = '';
    const label = wrap.closest('label');
    const control = label?.querySelector<HTMLElement>('input, select, textarea');
    if (label && control?.id) {
        label.htmlFor = control.id;
        if (!caption.id) caption.id = `${control.id}-caption`;
        if (!control.hasAttribute('aria-labelledby')) control.setAttribute('aria-labelledby', caption.id);
    }
    return dot;
}

// addInfoDots adds an info dot beside each caption under root with a
// data-info hint key that has none yet.
export function addInfoDots(root: ParentNode) {
    for (const caption of Array.from(root.querySelectorAll<HTMLElement>('[data-info]:not([data-info-done])'))) {
        addInfoDot(caption, caption.dataset.info as MessageKey);
    }
}

// relabelInfoDots names the info dots under root in the current language
// (applyDom translates their tips).
export function relabelInfoDots(root: ParentNode) {
    for (const dot of Array.from(root.querySelectorAll<HTMLElement>('.info-dot[data-info-label]'))) {
        dot.setAttribute('aria-label', aboutOf(dot.dataset.infoLabel ?? ''));
    }
}
