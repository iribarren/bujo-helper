import {describe, expect, it} from 'vitest';

import {emptyDoodle, ICON_NAMES, icon, isIconName, SKETCH_NAMES, sketch, type IconName} from './icons';

const SVG_NS = 'http://www.w3.org/2000/svg';

describe('icons', () => {
    it('include the header, tab, action and media type icons', () => {
        const wanted = [
            'download', 'printer', 'pencil', 'question', 'sliders', 'folder', 'upload', 'refresh', 'more',
            'check', 'close', 'search', 'arrow-right', 'chevron-left', 'chevron-right', 'info', 'alert', 'lightbulb',
            'books', 'movies', 'tv', 'albums', 'games', 'anime', 'manga', 'artworks', 'places', 'nature',
            'products', 'boardgames', 'podcasts',
        ];
        for (const name of wanted) expect(ICON_NAMES, name).toContain(name);
    });

    it('include the Settings icons: the key tab and the eye of the key toggles', () => {
        for (const name of ['key', 'eye', 'eye-off']) expect(isIconName(name), name).toBe(true);
    });

    it('include an icon for every page kind, keyed by its Go ID', () => {
        const kinds = ['dotgrid', 'moon', 'calendar', 'habits', 'quotes', 'map', 'recipes', 'conversions', 'plants'];
        for (const name of kinds) expect(isIconName(name), name).toBe(true);
    });

    for (const name of ICON_NAMES) {
        it(`draw ${name} as a hidden, unfocusable 24-unit stroke SVG`, () => {
            const node = icon(name);
            expect(node.namespaceURI).toBe(SVG_NS);
            expect(node.localName).toBe('svg');
            expect(node.getAttribute('aria-hidden')).toBe('true');
            expect(node.getAttribute('focusable')).toBe('false');
            expect(node.getAttribute('viewBox')).toBe('0 0 24 24');
            expect(node.getAttribute('stroke')).toBe('currentColor');
            expect(node.getAttribute('fill')).toBe('none');
            expect(node.childElementCount).toBeGreaterThan(0);
            for (const child of Array.from(node.children)) expect(child.namespaceURI).toBe(SVG_NS);
            expect(node.textContent).toBe('');
        });
    }

    it('are 20 units wide by default and take another size', () => {
        expect(icon('check').getAttribute('width')).toBe('20');
        const big = icon('check', 28);
        expect(big.getAttribute('width')).toBe('28');
        expect(big.getAttribute('height')).toBe('28');
    });

    it('are a new element on every call', () => {
        expect(icon('books')).not.toBe(icon('books'));
    });

    it('draw an empty hidden SVG for an unknown name', () => {
        const node = icon('no-such-icon' as IconName);
        expect(node.localName).toBe('svg');
        expect(node.getAttribute('aria-hidden')).toBe('true');
        expect(node.childElementCount).toBe(0);
    });

    it('tell a known name from an unknown one', () => {
        expect(isIconName('sliders')).toBe(true);
        expect(isIconName('no-such-icon')).toBe(false);
        expect(isIconName('toString')).toBe(false);
        expect(isIconName(undefined)).toBe(false);
    });
});

describe('sketches', () => {
    it('draw every print format, coloured by class, hidden and unfocusable', () => {
        for (const id of ['covers', 'cards', 'spines', 'stubs', 'fullpage', 'checklist', 'polaroid']) {
            const node = sketch(id);
            expect(node.namespaceURI, id).toBe(SVG_NS);
            expect(node.dataset.sketch, id).toBe(id);
            expect(node.getAttribute('viewBox'), id).toBe('0 0 40 34');
            expect(node.getAttribute('aria-hidden'), id).toBe('true');
            expect(node.getAttribute('focusable'), id).toBe('false');
            expect(node.classList.contains('sketch'), id).toBe(true);
            const shapes = Array.from(node.querySelectorAll('rect, path'));
            expect(shapes.length, id).toBeGreaterThan(0);
            // No colour in the markup: the stylesheet gives it.
            for (const shape of shapes) {
                expect(shape.getAttribute('class'), id).toMatch(/\b[fs]-[a-z-]+/);
                expect(shape.hasAttribute('fill') || shape.hasAttribute('stroke'), id).toBe(false);
            }
        }
        expect(SKETCH_NAMES).toContain('sheet');
    });

    it('draw a plain sheet for a format without a sketch', () => {
        expect(sketch('stickers').dataset.sketch).toBe('sheet');
        expect(sketch('toString').dataset.sketch).toBe('sheet');
    });

    it('draw the empty gallery doodle', () => {
        const node = emptyDoodle();
        expect(node.getAttribute('viewBox')).toBe('0 0 120 96');
        expect(node.getAttribute('aria-hidden')).toBe('true');
        expect(node.querySelectorAll('rect')).toHaveLength(3);
    });
});
