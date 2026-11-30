// The quick tour: a step-by-step walk through the app. Each step lights up
// one element of the page (a rounded spotlight; the rest is dimmed) and
// shows a paper card beside it with what it does, Back, Next and Skip tour.
// The tour is a modal <dialog> (index.html #tour), so the page underneath
// is out of reach, and the shortcuts that bail on an open dialog (Esc stop,
// Ctrl/Cmd+P) leave it alone. While it is open, Esc ends it, the arrow keys
// move between steps and Tab stays in the card. Steps whose element is
// hidden (a section hidden in Settings) are left out. Ending it in any way
// gives the focus back to the tour button and calls onEnd.

import {onLangChange, t, type MessageKey} from './i18n';

export interface TourStep {
    id: string;
    // The element the step lights up.
    target: string;
    title: MessageKey;
    text: MessageKey;
}

// TOUR_STEPS are the tour's steps, in order: the Download tab, then the
// other tabs and Settings.
export const TOUR_STEPS: readonly TourStep[] = [
    {id: 'types', target: '#step-collect', title: 'tour.types.title', text: 'tour.types.text'},
    {id: 'list', target: '#step-list', title: 'tour.list.title', text: 'tour.list.text'},
    {id: 'folder', target: '#step-where', title: 'tour.folder.title', text: 'tour.folder.text'},
    {id: 'download', target: '#start', title: 'tour.download.title', text: 'tour.download.text'},
    {id: 'print', target: '#tab-print', title: 'tour.print.title', text: 'tour.print.text'},
    {id: 'pages', target: '#tab-pages', title: 'tour.pages.title', text: 'tour.pages.text'},
    {id: 'settings', target: '#settings-open', title: 'tour.settings.title', text: 'tour.settings.text'},
];

export interface TourOptions {
    // The tour button: a click starts the tour, and the focus returns to it
    // when the tour ends.
    button: HTMLButtonElement;
    // Called before the steps are picked, e.g. to show the Download tab.
    beforeStart?: () => void;
    // Called when the tour ends: finished, skipped or closed.
    onEnd?: () => void;
}

export interface Tour {
    // start shows the first step; nothing happens while the tour is open.
    start(): void;
    // end closes the tour, if open.
    end(): void;
    isOpen(): boolean;
}

// The room left around the lit element, and between it and the card.
const SPOT_PAD = 8;
const CARD_GAP = 14;
// The card keeps this far from the window's edges.
const EDGE = 16;

function byId<T extends HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node) throw new Error(`missing #${id}`);
    return node as T;
}

// shown is whether node is on the page: present and not inside a hidden
// element.
function shown(node: Element | null): node is HTMLElement {
    return node instanceof HTMLElement && node.closest('[hidden]') === null;
}

function px(n: number): string {
    return `${Math.round(n)}px`;
}

export function initTour(opts: TourOptions): Tour {
    const ui = {
        dialog: byId<HTMLDialogElement>('tour'),
        spotlight: byId<HTMLDivElement>('tour-spotlight'),
        card: byId<HTMLDivElement>('tour-card'),
        step: byId<HTMLParagraphElement>('tour-step'),
        title: byId<HTMLHeadingElement>('tour-title'),
        text: byId<HTMLParagraphElement>('tour-text'),
        skip: byId<HTMLButtonElement>('tour-skip'),
        back: byId<HTMLButtonElement>('tour-back'),
        next: byId<HTMLButtonElement>('tour-next'),
    };
    // The steps of this run (the shown ones) and the one on show.
    let steps: TourStep[] = [];
    let index = 0;

    function target(): HTMLElement | null {
        const step = steps[index];
        return step ? document.querySelector<HTMLElement>(step.target) : null;
    }

    // place puts the spotlight around the step's element and the card below
    // it, or above it when there is no room below, else over the page's
    // bottom; always inside the window.
    function place() {
        const node = target();
        if (!node) return;
        const rect = node.getBoundingClientRect();
        const spot = {
            left: rect.left - SPOT_PAD,
            top: rect.top - SPOT_PAD,
            width: rect.width + 2 * SPOT_PAD,
            height: rect.height + 2 * SPOT_PAD,
        };
        ui.spotlight.style.left = px(spot.left);
        ui.spotlight.style.top = px(spot.top);
        ui.spotlight.style.width = px(spot.width);
        ui.spotlight.style.height = px(spot.height);

        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const cardWidth = ui.card.offsetWidth;
        const cardHeight = ui.card.offsetHeight;
        const below = spot.top + spot.height + CARD_GAP;
        const above = spot.top - CARD_GAP - cardHeight;
        let top: number;
        if (below + cardHeight <= vh - EDGE) top = below;
        else if (above >= EDGE) top = above;
        else top = vh - EDGE - cardHeight;
        const centred = rect.left + rect.width / 2 - cardWidth / 2;
        const left = Math.min(Math.max(centred, EDGE), Math.max(EDGE, vw - EDGE - cardWidth));
        ui.card.style.left = px(left);
        ui.card.style.top = px(Math.max(EDGE, top));
    }

    // render shows the step on show, in the current language.
    function render() {
        const step = steps[index];
        if (!step) return;
        const last = index === steps.length - 1;
        ui.step.textContent = t('tour.step', {n: index + 1, total: steps.length});
        ui.title.textContent = t(step.title);
        ui.text.textContent = t(step.text);
        ui.back.hidden = index === 0;
        ui.next.textContent = t(last ? 'tour.done' : 'tour.next');
        place();
    }

    function go(to: number) {
        if (to < 0 || to >= steps.length || to === index) return;
        const focused = document.activeElement;
        index = to;
        // The element may be scrolled out of view, e.g. the folder step in a
        // short window.
        target()?.scrollIntoView?.({block: 'nearest'});
        render();
        // Back hides on the first step: keep the focus in the card.
        if (focused instanceof HTMLElement && focused.hidden) ui.next.focus();
    }

    // focusable are the card's buttons the user can reach, in order.
    function focusable(): HTMLButtonElement[] {
        return [ui.skip, ui.back, ui.next].filter((button) => !button.hidden && !button.disabled);
    }

    function onKey(e: KeyboardEvent) {
        if (!isOpen()) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            end();
        } else if (e.key === 'ArrowRight' && !e.altKey) {
            e.preventDefault();
            go(index + 1);
        } else if (e.key === 'ArrowLeft' && !e.altKey) {
            e.preventDefault();
            go(index - 1);
        } else if (e.key === 'Tab') {
            e.preventDefault();
            const buttons = focusable();
            const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const step = e.shiftKey ? -1 : 1;
            const to = at < 0 ? (e.shiftKey ? buttons.length - 1 : 0) : (at + step + buttons.length) % buttons.length;
            buttons[to]?.focus();
        }
    }

    const onMove = () => place();

    function isOpen(): boolean {
        return ui.dialog.open;
    }

    function start() {
        if (isOpen()) return;
        opts.beforeStart?.();
        steps = TOUR_STEPS.filter((step) => shown(document.querySelector(step.target)));
        if (steps.length === 0) return;
        index = 0;
        ui.dialog.showModal();
        // Capture: the tour's keys go first, and an Esc it takes reaches
        // the page's own listeners already handled (defaultPrevented).
        document.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', onMove);
        // Capture, so a scroll inside the page (#app) counts too.
        window.addEventListener('scroll', onMove, true);
        target()?.scrollIntoView?.({block: 'nearest'});
        render();
        ui.next.focus();
    }

    function end() {
        if (!isOpen()) return;
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', onMove);
        window.removeEventListener('scroll', onMove, true);
        ui.dialog.close();
        opts.button.focus();
        opts.onEnd?.();
    }

    opts.button.addEventListener('click', start);
    ui.next.addEventListener('click', () => {
        if (index === steps.length - 1) end();
        else go(index + 1);
    });
    ui.back.addEventListener('click', () => go(index - 1));
    ui.skip.addEventListener('click', end);
    // The browser's own Esc on a modal dialog: end the tour the same way.
    ui.dialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        end();
    });
    onLangChange(() => {
        if (isOpen()) render();
    });

    return {start, end, isOpen};
}
