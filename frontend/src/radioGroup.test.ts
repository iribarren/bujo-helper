import {beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {initRadioGroup, mirrorSelect, type RadioGroup} from './radioGroup';

const OPTIONS = [
    {value: 'books', label: 'Books'},
    {value: 'movies', label: 'Movies'},
    {value: 'tv', label: 'TV'},
];

let container: HTMLDivElement;
let group: RadioGroup;
let onChange: Mock<() => void>;

function radio(value: string): HTMLButtonElement {
    const node = container.querySelector<HTMLButtonElement>(`[role="radio"][data-value="${value}"]`);
    if (!node) throw new Error(`missing radio ${value}`);
    return node;
}

function key(value: string, name: string) {
    radio(value).dispatchEvent(new KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true}));
}

// expectChecked checks that only value is checked and tabbable.
function expectChecked(value: string) {
    expect(group.value).toBe(value);
    for (const option of OPTIONS) {
        const on = option.value === value;
        expect(radio(option.value).getAttribute('aria-checked'), option.value).toBe(String(on));
        expect(radio(option.value).tabIndex, option.value).toBe(on ? 0 : -1);
    }
}

beforeEach(() => {
    document.body.innerHTML = '<div id="group" role="radiogroup"></div>';
    container = document.getElementById('group') as HTMLDivElement;
    onChange = vi.fn<() => void>();
    group = initRadioGroup(container, onChange);
    group.replaceOptions(OPTIONS);
});

describe('initRadioGroup', () => {
    it('renders a radio button per option, the first checked', () => {
        const radios = container.querySelectorAll('[role="radio"]');
        expect(Array.from(radios, (r) => r.textContent)).toEqual(['Books', 'Movies', 'TV']);
        expectChecked('books');
        expect(onChange).not.toHaveBeenCalled();
    });

    it('selects on click and reports the change', () => {
        radio('tv').click();
        expectChecked('tv');
        expect(onChange).toHaveBeenCalledTimes(1);
        radio('tv').click();
        expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('moves and selects with the arrow keys, wrapping, and focuses the radio', () => {
        key('books', 'ArrowRight');
        expectChecked('movies');
        expect(document.activeElement).toBe(radio('movies'));
        key('movies', 'ArrowDown');
        expectChecked('tv');
        key('tv', 'ArrowRight');
        expectChecked('books');
        key('books', 'ArrowLeft');
        expectChecked('tv');
        key('tv', 'ArrowUp');
        expectChecked('movies');
        expect(onChange).toHaveBeenCalledTimes(5);
    });

    it('jumps to the first and last radio with Home and End', () => {
        key('books', 'End');
        expectChecked('tv');
        key('tv', 'Home');
        expectChecked('books');
    });

    it('sets the value without reporting a change', () => {
        group.value = 'movies';
        expectChecked('movies');
        expect(onChange).not.toHaveBeenCalled();
    });

    it('keeps the selection when the options are replaced', () => {
        group.value = 'tv';
        group.replaceOptions(OPTIONS.map((o) => ({...o, label: o.label.toUpperCase()})));
        expectChecked('tv');
        expect(radio('tv').textContent).toBe('TV');
        expect(radio('books').textContent).toBe('BOOKS');
    });

    it('falls back to the first option when the selection is gone', () => {
        group.value = 'tv';
        group.replaceOptions(OPTIONS.slice(0, 2));
        expect(group.value).toBe('books');
    });

    it('disables every radio, also after the options are replaced', () => {
        group.disabled = true;
        expect(group.disabled).toBe(true);
        group.replaceOptions(OPTIONS);
        for (const option of OPTIONS) expect(radio(option.value).disabled).toBe(true);
        group.disabled = false;
        for (const option of OPTIONS) expect(radio(option.value).disabled).toBe(false);
    });

    it('shows a colour dot named by its label for a swatch option', () => {
        group.replaceOptions([
            {value: 'teal', label: 'Teal', swatch: '#2a9d8f'},
            {value: 'coral', label: 'Coral', title: 'Coral fill', swatch: '#ee8466'},
        ]);
        const teal = radio('teal');
        expect(teal.classList.contains('swatch-button')).toBe(true);
        expect(teal.getAttribute('aria-label')).toBe('Teal');
        expect(teal.title).toBe('Teal');
        expect(radio('coral').title).toBe('Coral fill');
        const dot = teal.querySelector<HTMLElement>('.swatch');
        expect(dot?.getAttribute('aria-hidden')).toBe('true');
        expect(dot?.style.backgroundColor).toBe('rgb(42, 157, 143)');
        expect(teal.textContent).toBe('');
        radio('coral').click();
        expect(group.value).toBe('coral');
        expect(radio('coral').getAttribute('aria-checked')).toBe('true');
    });

    it('keeps plain options as text buttons', () => {
        expect(radio('books').classList.contains('swatch-button')).toBe(false);
        expect(radio('books').hasAttribute('aria-label')).toBe(false);
        expect(radio('books').children).toHaveLength(0);
    });

    it("shows an option's icon before its label, named by the label alone", () => {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        group.replaceOptions([
            {value: 'books', label: 'Books', icon: svg},
            {value: 'other', label: 'Other'},
        ]);
        const books = radio('books');
        expect(books.firstElementChild).toBe(svg);
        expect(svg.getAttribute('aria-hidden')).toBe('true');
        expect(books.querySelector('span')?.textContent).toBe('Books');
        expect(books.textContent).toBe('Books');
        expect(books.hasAttribute('aria-label')).toBe(false);
        expect(books.title).toBe('Books');
        expect(radio('other').children).toHaveLength(0);
        // The keyboard still moves between icon radios.
        key('books', 'ArrowRight');
        expect(group.value).toBe('other');
    });
});

describe('radio class', () => {
    it('gives every radio the class, e.g. chip, keeping radio-button', () => {
        document.body.innerHTML = '<div id="chips" role="radiogroup"></div>';
        const chips = document.getElementById('chips') as HTMLDivElement;
        const chipGroup = initRadioGroup(chips, () => undefined, {radioClass: 'chip'});
        chipGroup.replaceOptions(OPTIONS);
        for (const node of Array.from(chips.querySelectorAll('[role="radio"]'))) {
            expect(node.className).toBe('radio-button chip');
        }
    });
});

describe('detail line', () => {
    it('shows a second line under the label, and no tooltip for an empty title', () => {
        group.replaceOptions([
            {value: 'mini', label: 'Mini', detail: '2.5 cm · 81/page', title: ''},
            {value: 'large', label: 'Large'},
        ]);
        const mini = radio('mini');
        expect(mini.querySelector('.radio-label')?.textContent).toBe('Mini');
        expect(mini.querySelector('.radio-detail')?.textContent).toBe('2.5 cm · 81/page');
        expect(mini.hasAttribute('title')).toBe(false);
        expect(radio('large').children).toHaveLength(0);
        expect(radio('large').title).toBe('Large');
    });
});

describe('replacing the options', () => {
    it('keeps focus on the radio of the same value', () => {
        radio('movies').focus();
        group.replaceOptions(OPTIONS.map((o) => ({...o, label: `${o.label}!`})));
        expect(document.activeElement).toBe(radio('movies'));
        expect(radio('movies').textContent).toBe('Movies!');
    });

    it('does not take focus when no radio had it', () => {
        document.body.insertAdjacentHTML('beforeend', '<input id="elsewhere">');
        const elsewhere = document.getElementById('elsewhere') as HTMLInputElement;
        elsewhere.focus();
        group.replaceOptions(OPTIONS);
        expect(document.activeElement).toBe(elsewhere);
    });
});

describe('mirrorSelect', () => {
    let select: HTMLSelectElement;
    let tiles: HTMLDivElement;
    let changes: Mock<() => void>;

    beforeEach(() => {
        document.body.innerHTML = '<select id="s" hidden><option value="a">A</option><option value="b">B</option></select>'
            + '<div id="tiles" role="radiogroup"></div>';
        select = document.getElementById('s') as HTMLSelectElement;
        tiles = document.getElementById('tiles') as HTMLDivElement;
        changes = vi.fn<() => void>();
        select.addEventListener('change', changes);
    });

    const tile = (value: string) => tiles.querySelector<HTMLButtonElement>(`[role="radio"][data-value="${value}"]`)!;

    it('shows the options of the select as radios, its value checked', () => {
        select.value = 'b';
        const mirror = mirrorSelect(select, tiles, (option) => ({title: `About ${option.textContent}`}), {radioClass: 'tile'});
        expect(Array.from(tiles.querySelectorAll('[role="radio"]'), (r) => r.textContent)).toEqual(['A', 'B']);
        expect(tile('b').getAttribute('aria-checked')).toBe('true');
        expect(tile('a').title).toBe('About A');
        expect(tile('a').className).toBe('radio-button tile');
        expect(mirror.group.value).toBe('b');
    });

    it('sets the select and reports a change when the user picks a radio', () => {
        mirrorSelect(select, tiles);
        tile('b').click();
        expect(select.value).toBe('b');
        expect(changes).toHaveBeenCalledTimes(1);
        tile('b').click();
        expect(changes).toHaveBeenCalledTimes(1);
    });

    it('follows the select on sync: new options, value and disabled, keeping unchanged radios', () => {
        const mirror = mirrorSelect(select, tiles);
        const a = tile('a');
        select.value = 'b';
        select.disabled = true;
        mirror.sync();
        expect(tile('a')).toBe(a);
        expect(tile('b').getAttribute('aria-checked')).toBe('true');
        expect(tile('a').disabled).toBe(true);
        select.append(new Option('C', 'c'));
        mirror.sync();
        expect(tiles.querySelectorAll('[role="radio"]')).toHaveLength(3);
        expect(changes).not.toHaveBeenCalled();
    });
});
