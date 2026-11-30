import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';

import {applyDom, setLang} from './i18n';
import {en} from './i18n/en';
import {es} from './i18n/es';
import {initTour, TOUR_STEPS, type Tour} from './tour';

// The tour runs on the real markup: its dialog, the tour button and the
// elements its steps point at.

function el<T extends HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node) throw new Error(`missing #${id}`);
    return node as T;
}

function key(name: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true, ...init});
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
}

const dialog = () => el<HTMLDialogElement>('tour');
const title = () => el('tour-title').textContent;
const counter = () => el('tour-step').textContent;

let tour: Tour;
const beforeStart = vi.fn();
const onEnd = vi.fn();

beforeAll(() => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.open = false;
    };
});

beforeEach(() => {
    const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
    document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
    beforeStart.mockReset();
    onEnd.mockReset();
    tour = initTour({button: el<HTMLButtonElement>('tour-open'), beforeStart, onEnd});
});

afterEach(() => {
    tour.end();
    setLang('en');
    applyDom(document);
});

describe('quick tour', () => {
    it('has seven steps, each pointing at an element of the page', () => {
        expect(TOUR_STEPS.map((step) => step.id)).toEqual(['types', 'list', 'folder', 'download', 'print', 'pages', 'settings']);
        for (const step of TOUR_STEPS) expect(document.querySelector(step.target), step.id).not.toBeNull();
    });

    it('opens from its button as a labelled modal dialog, with the focus in its card', () => {
        expect(el('tour-open').hidden).toBe(false);
        el('tour-open').click();
        expect(tour.isOpen()).toBe(true);
        expect(dialog().open).toBe(true);
        expect(dialog().getAttribute('aria-modal')).toBe('true');
        expect(dialog().getAttribute('aria-label')).toBe('Quick tour');
        expect(beforeStart).toHaveBeenCalledTimes(1);
        expect(counter()).toBe('Step 1 of 7');
        expect(title()).toBe(en['tour.types.title']);
        expect(el('tour-text').textContent).toBe(en['tour.types.text']);
        expect(document.activeElement).toBe(el('tour-next'));
        expect(el('tour-next').textContent).toBe('Next');
        expect(el('tour-back').hidden).toBe(true);
        // The step's text is announced as it changes.
        expect(el('tour-text').closest('[aria-live="polite"]')).not.toBeNull();
    });

    it('walks every step with Next and Back, the last one saying "Let\'s go!"', () => {
        tour.start();
        const titles = [title()];
        for (let i = 1; i < TOUR_STEPS.length; i++) {
            el('tour-next').click();
            titles.push(title());
        }
        expect(titles).toEqual(TOUR_STEPS.map((step) => en[step.title]));
        expect(counter()).toBe('Step 7 of 7');
        expect(el('tour-next').textContent).toBe("Let's go!");
        expect(el('tour-back').hidden).toBe(false);
        el('tour-back').click();
        expect(counter()).toBe('Step 6 of 7');
        expect(el('tour-next').textContent).toBe('Next');
    });

    it('mentions Ctrl+Enter on the Download covers step', () => {
        expect(en['tour.download.text']).toContain('Ctrl+Enter');
        expect(es['tour.download.text']).toContain('Ctrl+Enter');
    });

    it('ends with "Let\'s go!", giving the focus back to the tour button', () => {
        tour.start();
        for (let i = 1; i < TOUR_STEPS.length; i++) el('tour-next').click();
        el('tour-next').click();
        expect(tour.isOpen()).toBe(false);
        expect(dialog().open).toBe(false);
        expect(onEnd).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(el('tour-open'));
    });

    it('ends with Skip tour', () => {
        tour.start();
        el('tour-next').click();
        el('tour-skip').click();
        expect(tour.isOpen()).toBe(false);
        expect(onEnd).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(el('tour-open'));
    });

    it('ends with Esc, which reaches nothing else', () => {
        const later = vi.fn();
        document.addEventListener('keydown', later);
        tour.start();
        const esc = key('Escape');
        document.removeEventListener('keydown', later);
        expect(esc.defaultPrevented).toBe(true);
        expect(later).toHaveBeenCalledWith(expect.objectContaining({defaultPrevented: true}));
        expect(tour.isOpen()).toBe(false);
        expect(onEnd).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(el('tour-open'));
    });

    it('ends when the browser cancels the dialog (its own Esc)', () => {
        tour.start();
        const cancel = new Event('cancel', {cancelable: true});
        dialog().dispatchEvent(cancel);
        expect(cancel.defaultPrevented).toBe(true);
        expect(tour.isOpen()).toBe(false);
        expect(onEnd).toHaveBeenCalledTimes(1);
    });

    it('moves with the arrow keys, staying on the first and last steps', () => {
        tour.start();
        key('ArrowLeft');
        expect(counter()).toBe('Step 1 of 7');
        key('ArrowRight');
        key('ArrowRight');
        expect(counter()).toBe('Step 3 of 7');
        key('ArrowLeft');
        expect(counter()).toBe('Step 2 of 7');
        for (let i = 0; i < 10; i++) key('ArrowRight');
        expect(counter()).toBe('Step 7 of 7');
        expect(tour.isOpen()).toBe(true);
    });

    it('keeps Tab inside its card, both ways', () => {
        tour.start();
        el('tour-next').click();
        // Skip tour, Back, Next.
        el('tour-next').focus();
        const tab = key('Tab');
        expect(tab.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(el('tour-skip'));
        key('Tab', {shiftKey: true});
        expect(document.activeElement).toBe(el('tour-next'));
        key('Tab', {shiftKey: true});
        expect(document.activeElement).toBe(el('tour-back'));
        // On the first step Back is hidden: Skip tour then Next.
        el('tour-back').click();
        el('tour-skip').focus();
        key('Tab', {shiftKey: true});
        expect(document.activeElement).toBe(el('tour-next'));
    });

    it('leaves the keys alone once it ended', () => {
        tour.start();
        tour.end();
        expect(key('Escape').defaultPrevented).toBe(false);
        expect(key('ArrowRight').defaultPrevented).toBe(false);
    });

    it('skips the steps whose element is hidden, e.g. a section hidden in Settings', () => {
        el('panel-download').hidden = true;
        el('tab-download').hidden = true;
        el('tab-pages').hidden = true;
        tour.start();
        expect(counter()).toBe('Step 1 of 2');
        expect(title()).toBe(en['tour.print.title']);
        el('tour-next').click();
        expect(counter()).toBe('Step 2 of 2');
        expect(title()).toBe(en['tour.settings.title']);
    });

    it('starts once while open', () => {
        tour.start();
        el('tour-next').click();
        tour.start();
        expect(counter()).toBe('Step 2 of 7');
        expect(beforeStart).toHaveBeenCalledTimes(1);
    });

    it('lights up the step\'s element and puts the card beside it, following resizes and scrolls', () => {
        const target = document.querySelector<HTMLElement>(TOUR_STEPS[0].target)!;
        let rect = {x: 40, y: 100, width: 300, height: 120};
        target.getBoundingClientRect = () => DOMRect.fromRect(rect);
        tour.start();
        const spot = el('tour-spotlight');
        // 8 px around the element.
        expect([spot.style.left, spot.style.top, spot.style.width, spot.style.height]).toEqual(['32px', '92px', '316px', '136px']);
        rect = {x: 60, y: 300, width: 200, height: 50};
        window.dispatchEvent(new Event('resize'));
        expect([spot.style.left, spot.style.top]).toEqual(['52px', '292px']);
        rect = {x: 60, y: 250, width: 200, height: 50};
        el('app').dispatchEvent(new Event('scroll'));
        expect(spot.style.top).toBe('242px');
        expect(el('tour-card').style.top).not.toBe('');
    });

    describe('card placement', () => {
        // jsdom lays nothing out: stub the window, the card's size and the
        // step's element. The spotlight pads 8 px, the card sits 14 px from
        // it and keeps 16 px from the window's edges.
        const original = {width: window.innerWidth, height: window.innerHeight};

        function setWindow(width: number, height: number) {
            Object.defineProperty(window, 'innerWidth', {value: width, configurable: true});
            Object.defineProperty(window, 'innerHeight', {value: height, configurable: true});
        }

        function placeCard(rect: {x: number; y: number; width: number; height: number}, card = {width: 300, height: 200}) {
            const node = el('tour-card');
            Object.defineProperty(node, 'offsetWidth', {value: card.width, configurable: true});
            Object.defineProperty(node, 'offsetHeight', {value: card.height, configurable: true});
            document.querySelector<HTMLElement>(TOUR_STEPS[0].target)!.getBoundingClientRect = () => DOMRect.fromRect(rect);
            tour.start();
            return [node.style.left, node.style.top];
        }

        afterEach(() => setWindow(original.width, original.height));

        it('goes below the element, centred on it, when it fits there', () => {
            setWindow(1000, 800);
            // Spotlight 92..158; 158 + 14 = 172. Centre 200 - 150 = 50.
            expect(placeCard({x: 100, y: 100, width: 200, height: 50})).toEqual(['50px', '172px']);
        });

        it('goes above the element when there is no room below', () => {
            setWindow(1000, 800);
            // Below would end at 672 + 200 > 784; above: 592 - 14 - 200 = 378.
            expect(placeCard({x: 100, y: 600, width: 200, height: 50})).toEqual(['50px', '378px']);
        });

        it('sits on the window\'s bottom when there is room neither below nor above', () => {
            setWindow(1000, 400);
            // Below ends at 272 + 200 > 384; above starts at -72 < 16.
            expect(placeCard({x: 100, y: 150, width: 200, height: 100})).toEqual(['50px', '184px']);
        });

        it('keeps its top inside the window when the card is taller than the window', () => {
            setWindow(1000, 400);
            expect(placeCard({x: 100, y: 150, width: 200, height: 100}, {width: 300, height: 500})[1]).toBe('16px');
        });

        it('keeps 16 px from the left edge', () => {
            setWindow(1000, 800);
            // Centred would be 50 - 150 = -100.
            expect(placeCard({x: 0, y: 100, width: 100, height: 50})[0]).toBe('16px');
        });

        it('keeps 16 px from the right edge', () => {
            setWindow(1000, 800);
            // Centred would be 800; the furthest is 1000 - 16 - 300 = 684.
            expect(placeCard({x: 900, y: 100, width: 100, height: 50})[0]).toBe('684px');
        });

        it('starts at the left edge when the window is narrower than the card', () => {
            setWindow(200, 800);
            expect(placeCard({x: 50, y: 100, width: 100, height: 50})[0]).toBe('16px');
        });
    });

    it('speaks Spanish', () => {
        setLang('es');
        applyDom(document);
        tour.start();
        expect(dialog().getAttribute('aria-label')).toBe(es['tour.label']);
        expect(counter()).toBe('Paso 1 de 7');
        expect(title()).toBe(es['tour.types.title']);
        expect(el('tour-next').textContent).toBe(es['tour.next']);
        expect(el('tour-skip').textContent).toBe(es['tour.skip']);
        setLang('en');
        applyDom(document);
        expect(title()).toBe(en['tour.types.title']);
    });
});
