import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {setLang} from './i18n';
import {en} from './i18n/en';
import {es} from './i18n/es';
import {addInfoDot, addInfoDots, infoDot, initTooltips, isMacPlatform, shortcutKeys, type Tooltips} from './tooltip';

// The viewport jsdom reports.
const VIEW_W = window.innerWidth;
const VIEW_H = window.innerHeight;

let tips: Tooltips;

// place makes node report rect as its box.
function place(node: Element, rect: {left: number; top: number; width: number; height: number}) {
    node.getBoundingClientRect = () => ({
        ...rect,
        x: rect.left,
        y: rect.top,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
        toJSON: () => rect,
    });
}

function pointer(type: string, target: Element, init: MouseEventInit = {}) {
    target.dispatchEvent(new MouseEvent(type, {bubbles: true, cancelable: true, ...init}));
}

function hover(target: Element) {
    pointer('pointerover', target);
    vi.advanceTimersByTime(300);
}

function leave(target: Element) {
    pointer('pointerout', target, {relatedTarget: document.body});
}

function key(name: string, target: Element = document.body): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true});
    target.dispatchEvent(event);
    return event;
}

function shown(): boolean {
    return tips.bubble.classList.contains('show');
}

function text(): string {
    return tips.bubble.querySelector('.tooltip-text')?.textContent ?? '';
}

function chips(): string[] {
    return Array.from(tips.bubble.querySelectorAll('kbd'), (k) => k.textContent ?? '');
}

function button(attrs: Record<string, string>, label = ''): HTMLButtonElement {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = label;
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    document.body.append(node);
    place(node, {left: 300, top: 300, width: 44, height: 44});
    return node;
}

beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    tips = initTooltips(document, {mac: false});
    place(tips.bubble, {left: 0, top: 0, width: 120, height: 30});
});

afterEach(() => {
    tips.destroy();
    vi.useRealTimers();
    setLang('en');
});

describe('tooltips', () => {
    it('use one bubble, a tooltip with its own ID', () => {
        expect(tips.bubble.getAttribute('role')).toBe('tooltip');
        expect(tips.bubble.id).not.toBe('');
        expect(document.querySelectorAll('[role="tooltip"]').length).toBe(1);
        expect(shown()).toBe(false);
    });

    it('show after 300 ms of hover, not before', () => {
        const node = button({title: 'Open the settings', 'aria-label': 'Settings'});
        pointer('pointerover', node);
        vi.advanceTimersByTime(250);
        expect(shown()).toBe(false);
        vi.advanceTimersByTime(50);
        expect(shown()).toBe(true);
        expect(text()).toBe('Open the settings');
    });

    it('do not show when the pointer leaves before the delay', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        pointer('pointerover', node);
        leave(node);
        vi.advanceTimersByTime(500);
        expect(shown()).toBe(false);
    });

    it('show at once on keyboard focus, not on focus by a click', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        key('Tab');
        node.focus();
        expect(shown()).toBe(true);
        node.blur();
        expect(shown()).toBe(false);
        pointer('pointerdown', node);
        node.focus();
        expect(shown()).toBe(false);
    });

    it('follow a focused element that scrolls into view', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        key('Tab');
        node.focus();
        place(node, {left: 300, top: 200, width: 44, height: 44});
        document.dispatchEvent(new Event('scroll'));
        expect(shown()).toBe(true);
        expect(tips.bubble.style.top).toBe('160px');
    });

    it('move the title into data-tooltip while shown, and put it back after', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        hover(node);
        expect(node.hasAttribute('title')).toBe(false);
        expect(node.dataset.tooltip).toBe('Hint');
        leave(node);
        expect(shown()).toBe(false);
        expect(node.title).toBe('Hint');
        expect(node.hasAttribute('data-tooltip')).toBe(false);
    });

    it('keep the title moved after a click until the pointer leaves', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        hover(node);
        pointer('pointerdown', node);
        expect(shown()).toBe(false);
        expect(node.hasAttribute('title')).toBe(false);
        leave(node);
        expect(node.title).toBe('Hint');
    });

    // svgChild gives node an icon, an SVG element (not an HTMLElement).
    function svgChild(node: Element): SVGElement {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
        node.append(svg);
        return svg;
    }

    it('keep the title moved after a click on an icon until the pointer leaves the button', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        const svg = svgChild(node);
        const path = svg.firstElementChild!;
        hover(path);
        expect(shown()).toBe(true);
        pointer('pointerdown', path);
        expect(shown()).toBe(false);
        expect(node.hasAttribute('title')).toBe(false);
        // From the path to the button around it: still over the button.
        pointer('pointerout', path, {relatedTarget: node});
        pointer('pointerover', node);
        expect(node.hasAttribute('title')).toBe(false);
        leave(node);
        expect(node.title).toBe('Hint');
    });

    it('keep the title moved when the tip hides with the pointer on the icon', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        const label = document.createElement('span');
        node.append(label);
        const svg = svgChild(node);
        hover(label);
        pointer('pointerdown', label);
        pointer('pointerout', label, {relatedTarget: svg});
        hover(svg);
        expect(shown()).toBe(true);
        // Escape hides the tip with the pointer still on the icon.
        key('Escape');
        expect(shown()).toBe(false);
        expect(node.hasAttribute('title')).toBe(false);
        pointer('pointerout', svg, {relatedTarget: document.body});
        expect(node.title).toBe('Hint');
    });

    it('pick up a title set later', () => {
        const node = button({title: 'Old', 'aria-label': 'Thing'});
        hover(node);
        leave(node);
        node.title = 'New';
        hover(node);
        expect(text()).toBe('New');
        leave(node);
        expect(node.title).toBe('New');
    });

    it('keep a title set while shown', () => {
        const node = button({title: 'Old', 'aria-label': 'Thing'});
        hover(node);
        node.title = 'Newer';
        leave(node);
        expect(node.title).toBe('Newer');
    });

    it('show a data-tooltip and leave it in place', () => {
        const node = button({'data-tooltip': 'Kept', 'aria-label': 'Thing'});
        hover(node);
        expect(text()).toBe('Kept');
        leave(node);
        expect(node.dataset.tooltip).toBe('Kept');
        expect(node.hasAttribute('title')).toBe(false);
    });

    it('show the tip of the element under a child', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        const child = document.createElement('span');
        node.append(child);
        hover(child);
        expect(shown()).toBe(true);
        pointer('pointerout', child, {relatedTarget: node});
        expect(shown()).toBe(true);
    });

    it('do not show a tip that only repeats the visible text', () => {
        const node = button({title: 'Books'}, 'Books');
        hover(node);
        expect(shown()).toBe(false);
    });

    it('do not show an empty title', () => {
        const node = button({title: '', 'aria-label': 'Thing'});
        hover(node);
        expect(shown()).toBe(false);
    });

    it('describe the element by the bubble while shown, restoring its own description', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing', 'aria-describedby': 'other'});
        hover(node);
        expect(node.getAttribute('aria-describedby')).toBe(`other ${tips.bubble.id}`);
        leave(node);
        expect(node.getAttribute('aria-describedby')).toBe('other');
        const plain = button({title: 'Hint', 'aria-label': 'Thing'});
        hover(plain);
        expect(plain.getAttribute('aria-describedby')).toBe(tips.bubble.id);
        leave(plain);
        expect(plain.hasAttribute('aria-describedby')).toBe(false);
    });

    it('do not describe an element its tip already names', () => {
        const node = button({title: 'Previous page', 'aria-label': 'Previous page'});
        hover(node);
        expect(shown()).toBe(true);
        expect(node.hasAttribute('aria-describedby')).toBe(false);
    });

    it('hide on Escape without taking it from a dialog', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        hover(node);
        const event = key('Escape', node);
        expect(shown()).toBe(false);
        expect(event.defaultPrevented).toBe(false);
    });

    it('hide on a click, a scroll and when the window loses focus', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        hover(node);
        node.click();
        expect(shown()).toBe(false);
        leave(node);
        hover(node);
        document.dispatchEvent(new Event('scroll'));
        expect(shown()).toBe(false);
        leave(node);
        hover(node);
        window.dispatchEvent(new Event('blur'));
        expect(shown()).toBe(false);
    });

    // WebKitGTK 2.52 and Chromium 138 send pointer and mouse over/move
    // events to a disabled button itself (only mousedown, mouseup and
    // click are not sent), so its tip shows like any other.
    it('show the tip of a hovered disabled button', () => {
        const row = document.createElement('div');
        document.body.append(row);
        const node = document.createElement('button');
        node.disabled = true;
        node.title = 'Next page';
        node.setAttribute('aria-label', 'Next');
        row.append(node);
        place(node, {left: 300, top: 300, width: 44, height: 44});
        hover(node);
        expect(shown()).toBe(true);
        expect(text()).toBe('Next page');
        leave(node);
        expect(shown()).toBe(false);
        expect(node.title).toBe('Next page');
    });

    it('swallow a click that falls through a disabled button with a tip to its parent', () => {
        const row = document.createElement('div');
        document.body.append(row);
        const onRow = vi.fn();
        row.addEventListener('click', onRow);
        const node = document.createElement('button');
        node.disabled = true;
        node.title = 'Next page';
        row.append(node);
        place(node, {left: 300, top: 300, width: 44, height: 44});
        const through = new MouseEvent('click', {bubbles: true, cancelable: true, clientX: 320, clientY: 320});
        row.dispatchEvent(through);
        expect(onRow).not.toHaveBeenCalled();
        expect(through.defaultPrevented).toBe(true);
        // A click on the parent beside it, or once it is enabled, gets through.
        pointer('click', row, {clientX: 10, clientY: 10});
        expect(onRow).toHaveBeenCalledTimes(1);
        node.disabled = false;
        pointer('click', row, {clientX: 320, clientY: 320});
        expect(onRow).toHaveBeenCalledTimes(2);
    });
});

describe('disabled controls in the stylesheet', () => {
    it('are not made click-through (pointer-events: none), so a click on one reaches no ancestor', () => {
        const css = readFileSync(resolve(__dirname, 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        const rules = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selector, body]) => ({selector: selector.trim(), body}));
        const clickThrough = rules.filter((r) => r.selector.includes(':disabled') && /pointer-events\s*:\s*none/.test(r.body));
        expect(clickThrough.map((r) => r.selector)).toEqual([]);
    });
});

describe('tooltip position', () => {
    it('sits above the element, centred, its arrow on the centre', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        hover(node);
        expect(tips.bubble.classList.contains('below')).toBe(false);
        // Centre 322, bubble 120 wide; 300 - 10 gap - 30 high.
        expect(tips.bubble.style.left).toBe('262px');
        expect(tips.bubble.style.top).toBe('260px');
        expect(tips.bubble.style.getPropertyValue('--tooltip-arrow')).toBe('60px');
    });

    it('flips below when there is no room above', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        place(node, {left: 300, top: 12, width: 44, height: 44});
        hover(node);
        expect(tips.bubble.classList.contains('below')).toBe(true);
        expect(tips.bubble.style.top).toBe('66px');
    });

    it('stays 8 px inside the viewport, the arrow still on the element', () => {
        const node = button({title: 'Hint', 'aria-label': 'Thing'});
        place(node, {left: VIEW_W - 30, top: 300, width: 24, height: 24});
        hover(node);
        expect(tips.bubble.style.left).toBe(`${VIEW_W - 8 - 120}px`);
        // The element's centre is 110 px into the bubble; the arrow stops
        // 14 px from its rounded corner.
        expect(tips.bubble.style.getPropertyValue('--tooltip-arrow')).toBe('106px');
        leave(node);
        place(node, {left: 0, top: VIEW_H - 40, width: 20, height: 20});
        hover(node);
        expect(tips.bubble.style.left).toBe('8px');
        expect(tips.bubble.style.getPropertyValue('--tooltip-arrow')).toBe('14px');
    });

    it('goes inside an open dialog for the elements in it, else in the body', () => {
        const dialog = document.createElement('dialog');
        dialog.setAttribute('open', '');
        document.body.append(dialog);
        const inside = document.createElement('button');
        inside.title = 'Inside';
        inside.setAttribute('aria-label', 'In');
        dialog.append(inside);
        place(inside, {left: 300, top: 300, width: 44, height: 44});
        hover(inside);
        expect(tips.bubble.parentElement).toBe(dialog);
        leave(inside);
        const outside = button({title: 'Outside', 'aria-label': 'Out'});
        hover(outside);
        expect(tips.bubble.parentElement).toBe(document.body);
    });
});

describe('tooltip shortcuts', () => {
    it('show keycaps after the text', () => {
        const node = button({title: 'Start downloading', 'data-shortcut': 'Ctrl+Enter'}, 'Download');
        hover(node);
        expect(text()).toBe('Start downloading');
        expect(chips()).toEqual(['Ctrl', 'Enter']);
    });

    it('show a shortcut alone when there is no text', () => {
        const node = button({'data-shortcut': 'Esc'}, 'Stop');
        hover(node);
        expect(shown()).toBe(true);
        expect(text()).toBe('');
        expect(chips()).toEqual(['Esc']);
    });

    it('show ⌘ for Ctrl on a Mac', () => {
        tips.destroy();
        tips = initTooltips(document, {mac: true});
        place(tips.bubble, {left: 0, top: 0, width: 120, height: 30});
        const node = button({title: 'Save the PDF', 'data-shortcut': 'Ctrl+P'}, 'Export');
        hover(node);
        expect(chips()).toEqual(['⌘', 'P']);
    });

    it('split shortcuts into keys', () => {
        expect(shortcutKeys('Ctrl+Enter', false)).toEqual(['Ctrl', 'Enter']);
        expect(shortcutKeys('Ctrl + P', true)).toEqual(['⌘', 'P']);
        expect(shortcutKeys('Esc', true)).toEqual(['Esc']);
    });

    it('tell a Mac by its platform', () => {
        expect(isMacPlatform({platform: 'MacIntel'})).toBe(true);
        expect(isMacPlatform({platform: '', userAgentData: {platform: 'macOS'}})).toBe(true);
        expect(isMacPlatform({platform: 'Linux x86_64'})).toBe(false);
        expect(isMacPlatform({platform: 'Win32', userAgentData: {platform: 'Windows'}})).toBe(false);
    });
});

describe('info dots', () => {
    it('are buttons named after their label, the hint their tooltip', () => {
        const dot = infoDot('download.countryTitle', 'download.country');
        expect(dot.type).toBe('button');
        expect(dot.classList.contains('info-dot')).toBe(true);
        expect(dot.getAttribute('aria-label')).toBe('About Country');
        expect(dot.title).toBe(en['download.countryTitle']);
        expect(dot.dataset.i18nTitle).toBe('download.countryTitle');
        // The "?" is drawn by CSS, so the label text around it stays clean.
        expect(dot.textContent).toBe('');
    });

    it('show their tip on a click', () => {
        const dot = infoDot('download.countryTitle', 'download.country');
        document.body.append(dot);
        place(dot, {left: 300, top: 300, width: 22, height: 22});
        dot.click();
        expect(shown()).toBe(true);
        expect(text()).toBe(en['download.countryTitle']);
        expect(dot.getAttribute('aria-describedby')).toBe(tips.bubble.id);
    });

    it('sit beside a label caption, the control still labelled by the caption', () => {
        const field = document.createElement('label');
        const caption = document.createElement('span');
        caption.dataset.i18n = 'download.country';
        caption.textContent = 'Country';
        const input = document.createElement('input');
        input.id = 'test-country';
        field.append(caption, input);
        document.body.append(field);
        const dot = addInfoDot(caption, 'download.countryTitle');
        expect(caption.parentElement?.classList.contains('field-caption')).toBe(true);
        expect(caption.nextElementSibling).toBe(dot);
        expect(field.textContent).toBe('Country');
        // The label points at the control, not at the dot before it.
        expect(field.htmlFor).toBe('test-country');
        expect(input.getAttribute('aria-labelledby')).toBe(caption.id);
        expect(caption.id).not.toBe('');
    });

    it('come from data-info captions, once', () => {
        document.body.innerHTML = '<label><span data-i18n="download.country" data-info="download.countryTitle">Country</span>'
            + '<input id="test-country"/></label>';
        addInfoDots(document);
        addInfoDots(document);
        expect(document.querySelectorAll('.info-dot').length).toBe(1);
        expect(document.querySelector('.info-dot')?.getAttribute('aria-label')).toBe('About Country');
    });

    it('follow the language', () => {
        const dot = infoDot('download.countryTitle', 'download.country');
        document.body.append(dot);
        setLang('es');
        expect(dot.getAttribute('aria-label')).toBe(es['app.infoAbout'].replace('{label}', es['download.country']));
    });
});
