import {describe, expect, it} from 'vitest';

import {ICON_NAMES, icon, isIconName, type IconName} from './icons';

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
