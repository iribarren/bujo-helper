import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest';

import {GetSettings, LetteringFonts, SaveSettings} from '../wailsjs/go/main/App';
import {BrowserOpenURL} from '../wailsjs/runtime/runtime';
import {applyDom, setLang} from './i18n';
import {icon} from './icons';
import {fontFamily} from './lettering';
import {initSettings, type SettingsDialog} from './settings';

// Fonts as LetteringFonts sends them (see app.go): the Go fonts first, an
// OFL font and the Apache 2.0 one.
const {fontList} = vi.hoisted(() => {
    const font = (id: string, label: string, licence: string) => ({
        id, label, licence, group: 'display', hollow: 'stroke',
        url: `/fonts/${id}.ttf`, licenceUrl: `/fonts/${id}/licence`, default: id === 'go',
    });
    return {
        fontList: [
            font('go', 'Default', 'BSD 3-Clause (Go fonts)'),
            font('pacifico', 'Pacifico', 'SIL OFL 1.1'),
            font('luckiest-guy', 'Luckiest Guy', 'Apache 2.0'),
        ],
    };
});

vi.mock('../wailsjs/go/main/App', async (importOriginal) => {
    const original = await importOriginal<Record<string, unknown>>();
    const stubs: Record<string, unknown> = {};
    for (const name of Object.keys(original)) {
        stubs[name] = vi.fn(async () => undefined);
    }
    stubs.GetSettings = vi.fn(async () => ({tmdbApiKey: '', igdbClientId: '', igdbClientSecret: '', bhlApiKey: '', bggToken: '', language: ''}));
    stubs.LetteringFonts = vi.fn(async () => fontList);
    // The lists of the Sections tree.
    const items = (...ids: string[]) => ids.map((id, i) => ({id, label: id, default: i === 0}));
    stubs.MediaTypes = vi.fn(async () => items('books', 'movies'));
    stubs.PrintPapers = vi.fn(async () => items('a4', 'letter', 'a5'));
    stubs.PrintFormats = vi.fn(async () => items('covers', 'cards'));
    stubs.PrintSizes = vi.fn(async () => items('standard', 'mini'));
    stubs.PrintCropModes = vi.fn(async () => items('wallet'));
    stubs.PrintCutModes = vi.fn(async () => items('border', 'none'));
    stubs.PageKinds = vi.fn(async () => items('dotgrid', 'moon'));
    return stubs;
});
vi.mock('../wailsjs/runtime/runtime', () => ({BrowserOpenURL: vi.fn()}));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

function el<T extends HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node) throw new Error(`missing #${id}`);
    return node as T;
}

// fontItem is the About entry of the font id.
function fontItem(id: string): HTMLDetailsElement {
    const node = el('about-fonts').querySelector<HTMLDetailsElement>(`details[data-font="${id}"]`);
    if (!node) throw new Error(`missing font ${id}`);
    return node;
}

// toggle opens or closes a font's licence as a click on its summary would,
// and waits for the "toggle" event jsdom queues.
async function toggle(item: HTMLDetailsElement, open: boolean) {
    item.open = open;
    await new Promise((done) => setTimeout(done, 0));
}

function licenceText(text: string) {
    return {ok: true, status: 200, text: async () => text} as Response;
}

let dialog: SettingsDialog;

beforeAll(() => {
    const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
    document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.open = false;
    };
    dialog = initSettings({onChange: () => {}});
});

afterEach(() => {
    setLang('en');
    applyDom(document);
});

describe('Settings About', () => {
    it('shows the font list error and lists the fonts at the next open', async () => {
        vi.mocked(LetteringFonts).mockRejectedValueOnce(new Error('boom'));
        dialog.open();
        await vi.waitFor(() => expect(el('about-fonts-status').textContent).toBe('Could not load lettering fonts: boom'));
        expect(el('about-fonts').children.length).toBe(0);

        dialog.open();
        await vi.waitFor(() => expect(el('about-fonts').querySelectorAll('details').length).toBe(fontList.length));
        expect(el('about-fonts-status').textContent).toBe('');
    });

    it('lists every bundled font with its licence name, and pdf.js', async () => {
        dialog.open();
        await vi.waitFor(() => expect(el('about-fonts').querySelectorAll('details').length).toBe(fontList.length));
        const rows = Array.from(el('about-fonts').querySelectorAll('summary')).map((s) => s.textContent?.replace(/\s+/g, ' ').trim());
        expect(rows).toEqual([
            'Go fonts (default) BSD 3-Clause (Go fonts)',
            'Pacifico SIL OFL 1.1',
            'Luckiest Guy Apache 2.0',
        ]);
        expect(el('settings-about').textContent).toContain('pdf.js');
        expect(el('settings-about').textContent).toContain('Apache 2.0');
        // The dialog lists the fonts once, however often it opens.
        dialog.open();
        await Promise.resolve();
        expect(el('about-fonts').querySelectorAll('details').length).toBe(fontList.length);
    });

    it('fetches a licence once, when it is first opened, and shows it', async () => {
        fetchMock.mockResolvedValueOnce(licenceText('SIL OPEN FONT LICENSE Version 1.1'));
        const item = fontItem('pacifico');
        expect(fetchMock).not.toHaveBeenCalled();
        await toggle(item, true);
        await vi.waitFor(() => expect(item.querySelector('pre')?.textContent).toBe('SIL OPEN FONT LICENSE Version 1.1'));
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledWith('/fonts/pacifico/licence');
        await toggle(item, false);
        await toggle(item, true);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(item.querySelector('pre')?.textContent).toBe('SIL OPEN FONT LICENSE Version 1.1');
    });

    it('shows an error when the licence cannot be read, and tries again at the next open', async () => {
        fetchMock.mockResolvedValueOnce({ok: false, status: 404, text: async () => 'not found'} as Response);
        const item = fontItem('luckiest-guy');
        await toggle(item, true);
        await vi.waitFor(() => expect(item.querySelector('[role="alert"]')?.textContent).toBe('Could not read the licence: HTTP 404'));
        expect(item.querySelector('pre')?.hidden).toBe(true);

        fetchMock.mockRejectedValueOnce(new Error('offline'));
        await toggle(item, false);
        await toggle(item, true);
        await vi.waitFor(() => expect(item.querySelector('[role="alert"]')?.textContent).toBe('Could not read the licence: offline'));

        fetchMock.mockResolvedValueOnce(licenceText('Apache License Version 2.0'));
        await toggle(item, false);
        await toggle(item, true);
        await vi.waitFor(() => expect(item.querySelector('pre')?.textContent).toBe('Apache License Version 2.0'));
        expect(item.querySelector('pre')?.hidden).toBe(false);
        expect(item.querySelector('[role="alert"]')?.textContent).toBe('');
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('names the Go fonts and the section in Spanish', () => {
        setLang('es');
        applyDom(document);
        const about = el('settings-about');
        expect(document.getElementById(about.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Acerca de');
        expect(fontItem('go').querySelector('summary')?.textContent).toContain('Fuentes Go (predeterminadas)');
    });
});

describe('BoardGameGeek token', () => {
    const saved = {tmdbApiKey: '', igdbClientId: '', igdbClientSecret: '', bhlApiKey: '', bggToken: 'saved-token', language: ''};

    afterEach(() => {
        el('settings-close').click();
        vi.mocked(SaveSettings).mockClear();
    });

    it('loads the saved token into a masked input that the toggle shows', async () => {
        vi.mocked(GetSettings).mockResolvedValueOnce(saved as never);
        dialog.open();
        await vi.waitFor(() => expect(el<HTMLInputElement>('bgg-token').value).toBe('saved-token'));
        expect(dialog.hasBGGToken()).toBe(true);
        const input = el<HTMLInputElement>('bgg-token');
        const toggle = el<HTMLButtonElement>('bgg-token-toggle');
        expect(input.type).toBe('password');
        expect(toggle.getAttribute('aria-pressed')).toBe('false');
        toggle.click();
        expect(input.type).toBe('text');
        expect(toggle.getAttribute('aria-pressed')).toBe('true');
        toggle.click();
        expect(input.type).toBe('password');
    });

    it('saves the token with the other settings when Enter is pressed in it', async () => {
        dialog.open();
        await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
        const input = el<HTMLInputElement>('bgg-token');
        input.value = 'new-token';
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
        await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(SaveSettings).mock.calls[0][0]).toMatchObject({bggToken: 'new-token'});
    });

    it('reports no token when none is saved', async () => {
        dialog.open();
        await vi.waitFor(() => expect(el<HTMLInputElement>('bgg-token').value).toBe(''));
        expect(dialog.hasBGGToken()).toBe(false);
    });

    it('says when it is needed and links to the BoardGameGeek applications page', () => {
        expect(el('bgg-token').closest('.field')?.textContent).toContain('Only needed when this build has no BoardGameGeek token built in.');
        const link = el<HTMLAnchorElement>('bgg-link');
        expect(link.href).toBe('https://boardgamegeek.com/applications');
        const click = new MouseEvent('click', {bubbles: true, cancelable: true});
        link.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        expect(BrowserOpenURL).toHaveBeenCalledWith('https://boardgamegeek.com/applications');
    });
});

describe('Settings About BoardGameGeek credit', () => {
    it('credits BoardGameGeek with the Powered by BGG logo linked to it', () => {
        const about = el('settings-about');
        expect(about.textContent).toContain('BoardGameGeek');
        const link = el<HTMLAnchorElement>('bgg-logo-about');
        expect(about.contains(link)).toBe(true);
        expect(link.href).toBe('https://boardgamegeek.com/');
        expect(link.getAttribute('aria-label')).toBe('Powered by BGG');
        const images = Array.from(link.querySelectorAll('img'));
        expect(images.map((img) => img.getAttribute('src') ?? '')).toEqual([
            expect.stringContaining('powered-by-bgg-rgb'),
            expect.stringContaining('powered-by-bgg-reversed-rgb'),
        ]);
        for (const img of images) expect(img.alt).toBe('Powered by BGG');
        const click = new MouseEvent('click', {bubbles: true, cancelable: true});
        link.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        expect(BrowserOpenURL).toHaveBeenCalledWith('https://boardgamegeek.com/');
    });

    it('names the token field in Spanish', () => {
        setLang('es');
        applyDom(document);
        expect(document.querySelector('label[for="bgg-token"]')?.textContent).toBe('Token de BoardGameGeek');
    });
});

describe('Theme', () => {
    const saved = {tmdbApiKey: '', igdbClientId: '', igdbClientSecret: '', bhlApiKey: '', bggToken: '', language: ''};
    const root = document.documentElement;

    // themeRadio is the Theme radio for value ("" is System).
    function themeRadio(value: string): HTMLButtonElement {
        const node = el('theme').querySelector<HTMLButtonElement>(`[role="radio"][data-value="${value}"]`);
        if (!node) throw new Error(`missing theme radio "${value}"`);
        return node;
    }

    function checkedTheme(): string | undefined {
        return el('theme').querySelector<HTMLButtonElement>('[aria-checked="true"]')?.dataset.value;
    }

    afterEach(() => {
        el('settings-close').click();
        vi.mocked(SaveSettings).mockClear();
        delete root.dataset.theme;
    });

    it('comes right after the language, with System, Light and Dark', () => {
        const field = el('theme').closest('.field');
        expect(field?.previousElementSibling).toBe(el('language').closest('.field'));
        expect(el('theme').getAttribute('role')).toBe('radiogroup');
        const radios = Array.from(el('theme').querySelectorAll<HTMLButtonElement>('[role="radio"]'));
        expect(radios.map((r) => [r.dataset.value, r.textContent])).toEqual([
            ['', 'System'],
            ['light', 'Light'],
            ['dark', 'Dark'],
        ]);
        expect(document.getElementById(el('theme').getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Theme');
    });

    it('shows the saved theme, and System when none is saved', async () => {
        vi.mocked(GetSettings).mockResolvedValueOnce({...saved, theme: 'light'} as never);
        dialog.open();
        await vi.waitFor(() => expect(checkedTheme()).toBe('light'));
        el('settings-close').click();

        vi.mocked(GetSettings).mockResolvedValueOnce(saved as never);
        dialog.open();
        await vi.waitFor(() => expect(checkedTheme()).toBe(''));
    });

    it('saves the picked theme with the other settings and applies it at once', async () => {
        dialog.open();
        await vi.waitFor(() => expect(checkedTheme()).toBe(''));
        themeRadio('dark').click();
        expect(root.hasAttribute('data-theme')).toBe(false);
        el('settings-save').click();
        await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(SaveSettings).mock.calls[0][0]).toMatchObject({theme: 'dark', language: '', bggToken: ''});
        await vi.waitFor(() => expect(root.dataset.theme).toBe('dark'));
    });

    it('follows the system again when System is saved', async () => {
        root.dataset.theme = 'dark';
        vi.mocked(GetSettings).mockResolvedValueOnce({...saved, theme: 'dark'} as never);
        dialog.open();
        await vi.waitFor(() => expect(checkedTheme()).toBe('dark'));
        themeRadio('').click();
        el('settings-save').click();
        await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(SaveSettings).mock.calls[0][0]).toMatchObject({theme: ''});
        await vi.waitFor(() => expect(root.hasAttribute('data-theme')).toBe(false));
    });

    it('keeps the current theme when saving fails', async () => {
        vi.mocked(SaveSettings).mockRejectedValueOnce(new Error('disk full'));
        dialog.open();
        await vi.waitFor(() => expect(checkedTheme()).toBe(''));
        themeRadio('light').click();
        el('settings-save').click();
        await vi.waitFor(() => expect(el('settings-status').textContent).toBe('disk full'));
        expect(root.hasAttribute('data-theme')).toBe(false);
    });

    it('names the theme and its options in Spanish, keeping the choice', async () => {
        vi.mocked(GetSettings).mockResolvedValueOnce({...saved, theme: 'dark'} as never);
        dialog.open();
        await vi.waitFor(() => expect(checkedTheme()).toBe('dark'));
        setLang('es');
        applyDom(document);
        expect(document.getElementById('theme-label')?.textContent).toBe('Tema');
        const labels = Array.from(el('theme').querySelectorAll('[role="radio"]')).map((r) => r.textContent);
        expect(labels).toEqual(['Sistema', 'Claro', 'Oscuro']);
        expect(checkedTheme()).toBe('dark');
    });
});

describe('Printable style', () => {
    const saved = {tmdbApiKey: '', igdbClientId: '', igdbClientSecret: '', bhlApiKey: '', bggToken: '', language: ''};

    // styleRadio is the Printable style radio for value ("" is Classic).
    function styleRadio(value: string): HTMLButtonElement {
        const node = el('print-style').querySelector<HTMLButtonElement>(`[role="radio"][data-value="${value}"]`);
        if (!node) throw new Error(`missing printable style radio "${value}"`);
        return node;
    }

    function checkedStyle(): string | undefined {
        return el('print-style').querySelector<HTMLButtonElement>('[aria-checked="true"]')?.dataset.value;
    }

    afterEach(() => {
        el('settings-close').click();
        vi.mocked(SaveSettings).mockClear();
        delete document.documentElement.dataset.theme;
    });

    it('comes right after the theme, with Classic and Cozy and a hint', () => {
        const field = el('print-style').closest('.field');
        expect(field?.previousElementSibling).toBe(el('theme').closest('.field'));
        expect(el('print-style').getAttribute('role')).toBe('radiogroup');
        expect(el('print-style').classList.contains('segmented')).toBe(true);
        const radios = Array.from(el('print-style').querySelectorAll<HTMLButtonElement>('[role="radio"]'));
        expect(radios.map((r) => [r.dataset.value, r.textContent])).toEqual([
            ['', 'Classic'],
            ['cozy', 'Cozy'],
        ]);
        expect(document.getElementById(el('print-style').getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Printable style');
        expect(field?.querySelector('.hint')?.textContent).toBe('Cozy adds washi tape, doodles and dashed cut lines to everything you print.');
    });

    it('shows the saved style, and Classic when none is saved', async () => {
        vi.mocked(GetSettings).mockResolvedValueOnce({...saved, printStyle: 'cozy'} as never);
        dialog.open();
        await vi.waitFor(() => expect(checkedStyle()).toBe('cozy'));
        expect(dialog.printStyle()).toBe('cozy');
        el('settings-close').click();

        vi.mocked(GetSettings).mockResolvedValueOnce(saved as never);
        dialog.open();
        await vi.waitFor(() => expect(checkedStyle()).toBe(''));
        expect(dialog.printStyle()).toBe('');
    });

    it('saves the picked style with the other settings', async () => {
        vi.mocked(GetSettings).mockResolvedValueOnce(saved as never);
        dialog.open();
        await vi.waitFor(() => expect(checkedStyle()).toBe(''));
        styleRadio('cozy').click();
        el('settings-save').click();
        await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(SaveSettings).mock.calls[0][0]).toMatchObject({printStyle: 'cozy', theme: '', language: ''});
        await vi.waitFor(() => expect(el('settings-status').textContent).toBe('Saved'));

        styleRadio('').click();
        el('settings-save').click();
        await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledTimes(2));
        expect(vi.mocked(SaveSettings).mock.calls[1][0]).toMatchObject({printStyle: ''});
    });

    it('keeps a saved Cozy when another setting is saved', async () => {
        // Go saves what the dialog sends: a style left out would go back to
        // Classic.
        vi.mocked(GetSettings).mockResolvedValue({...saved, printStyle: 'cozy'} as never);
        try {
            dialog.open();
            await vi.waitFor(() => expect(checkedStyle()).toBe('cozy'));
            el<HTMLInputElement>('bgg-token').value = 'token';
            el('settings-save').click();
            await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledTimes(1));
            expect(vi.mocked(SaveSettings).mock.calls[0][0]).toMatchObject({printStyle: 'cozy', bggToken: 'token'});
        } finally {
            vi.mocked(GetSettings).mockResolvedValue(saved as never);
            el<HTMLInputElement>('bgg-token').value = '';
        }
    });

    it('names the style and its options in Spanish, keeping the choice', async () => {
        vi.mocked(GetSettings).mockResolvedValueOnce({...saved, printStyle: 'cozy'} as never);
        dialog.open();
        await vi.waitFor(() => expect(checkedStyle()).toBe('cozy'));
        setLang('es');
        applyDom(document);
        expect(document.getElementById('print-style-label')?.textContent).toBe('Estilo de impresión');
        const labels = Array.from(el('print-style').querySelectorAll('[role="radio"]')).map((r) => r.textContent);
        expect(labels).toEqual(['Clásico', 'Acogedor']);
        expect(el('print-style').closest('.field')?.querySelector('.hint')?.textContent).toBe(
            'Acogedor añade cinta washi, garabatos y líneas de corte discontinuas a todo lo que imprimes.');
        expect(checkedStyle()).toBe('cozy');
    });
});

describe('Sections shown', () => {
    const saved = {tmdbApiKey: '', igdbClientId: '', igdbClientSecret: '', bhlApiKey: '', bggToken: '', language: ''};

    function sectionBox(id: string): HTMLInputElement {
        const node = el('view-config').querySelector<HTMLInputElement>(`[data-section="${id}"] > legend input`);
        if (!node) throw new Error(`missing section ${id}`);
        return node;
    }

    function box(list: string, item: string): HTMLInputElement {
        const node = el('view-config').querySelector<HTMLInputElement>(`[data-list="${list}"] input[data-item="${item}"]`);
        if (!node) throw new Error(`missing ${list}/${item}`);
        return node;
    }

    async function openWith(view?: object) {
        vi.mocked(GetSettings).mockResolvedValueOnce({...saved, view} as never);
        dialog.open();
        await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
        await vi.waitFor(() => expect(box('paper', 'a4')).toBeTruthy());
    }

    afterEach(() => {
        el('settings-close').click();
        vi.mocked(SaveSettings).mockClear();
        delete document.documentElement.dataset.theme;
    });

    it('comes after the printable style, last in General, under its heading', () => {
        const part = el('settings-sections');
        expect(part.previousElementSibling).toBe(el('print-style').closest('.field'));
        expect(part.nextElementSibling).toBeNull();
        expect(part.parentElement?.getAttribute('aria-labelledby')).toBe('settings-tab-general');
        expect(document.getElementById(part.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Sections shown');
        expect(part.contains(el('view-config'))).toBe(true);
    });

    it('lists the sections and the items Go sends, all ticked when no view is saved', async () => {
        await openWith(undefined);
        const sections = Array.from(el('view-config').querySelectorAll<HTMLElement>('[data-section]'), (s) => s.dataset.section);
        expect(sections).toEqual(['download', 'print', 'pages']);
        for (const input of el('view-config').querySelectorAll<HTMLInputElement>('input[data-item]')) expect(input.checked).toBe(true);
        expect(sectionBox('print').disabled).toBe(true);
    });

    it('shows the saved view each time it opens', async () => {
        await openWith({hiddenSections: ['download'], hidden: {paper: ['letter']}});
        expect(sectionBox('download').checked).toBe(false);
        expect(box('paper', 'letter').checked).toBe(false);
        box('paper', 'a5').click();
        el('settings-close').click();

        await openWith(undefined);
        expect(sectionBox('download').checked).toBe(true);
        expect(box('paper', 'letter').checked).toBe(true);
        expect(box('paper', 'a5').checked).toBe(true);
    });

    it('shows the default ticked when the saved view hides a whole list', async () => {
        await openWith({hidden: {pageKind: ['dotgrid', 'moon']}});
        expect(box('pageKind', 'dotgrid').checked).toBe(true);
        expect(box('pageKind', 'moon').checked).toBe(false);
        expect(box('pageKind', 'dotgrid').disabled).toBe(true);
    });

    it('saves the view with the other settings and the theme', async () => {
        await openWith(undefined);
        box('paper', 'letter').click();
        sectionBox('pages').click();
        document.querySelector<HTMLButtonElement>('#theme [data-value="dark"]')?.click();
        el<HTMLInputElement>('bgg-token').value = 'token';
        el('settings-save').click();
        await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(SaveSettings).mock.calls[0][0]).toMatchObject({
            theme: 'dark',
            bggToken: 'token',
            language: '',
            view: {hiddenSections: ['pages'], hidden: {paper: ['letter']}},
        });
        await vi.waitFor(() => expect(el('settings-status').textContent).toBe('Saved'));
    });

    it('gives the saved view once loaded, and the new one once saved', async () => {
        await openWith({hiddenSections: ['pages'], hidden: {paper: ['letter']}});
        expect(dialog.view()).toEqual({hiddenSections: ['pages'], hidden: {paper: ['letter']}});
        box('paper', 'a5').click();
        // Unsaved ticks are not the saved view.
        expect(dialog.view()).toEqual({hiddenSections: ['pages'], hidden: {paper: ['letter']}});
        vi.mocked(GetSettings).mockResolvedValueOnce({...saved, view: {hidden: {paper: ['letter', 'a5']}}} as never);
        el('settings-save').click();
        await vi.waitFor(() => expect(el('settings-status').textContent).toBe('Saved'));
        expect(dialog.view()).toEqual({hidden: {paper: ['letter', 'a5']}});
    });

    it('gives no view for an older settings file', async () => {
        await openWith(undefined);
        expect(dialog.view()).toBeUndefined();
    });

    it('saves an empty view when everything is shown', async () => {
        await openWith(undefined);
        el('settings-save').click();
        await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledTimes(1));
        const view = vi.mocked(SaveSettings).mock.calls[0][0].view;
        expect(view?.hiddenSections).toBeUndefined();
        expect(view?.hidden).toBeUndefined();
    });

    it('keeps the ticks when saving fails', async () => {
        vi.mocked(SaveSettings).mockRejectedValueOnce(new Error('disk full'));
        await openWith(undefined);
        box('paper', 'letter').click();
        el('settings-save').click();
        await vi.waitFor(() => expect(el('settings-status').textContent).toBe('disk full'));
        expect(box('paper', 'letter').checked).toBe(false);
    });

    it('clears the status when a box changes', async () => {
        vi.mocked(SaveSettings).mockRejectedValueOnce(new Error('disk full'));
        await openWith(undefined);
        el('settings-save').click();
        await vi.waitFor(() => expect(el('settings-status').textContent).toBe('disk full'));
        box('media', 'movies').click();
        expect(el('settings-status').textContent).toBe('');
    });

    it('names the part in Spanish', async () => {
        await openWith(undefined);
        setLang('es');
        applyDom(document);
        expect(el('sections-title').textContent).toBe('Secciones visibles');
        expect(el('view-config').querySelector('[data-section="pages"] > legend label')?.textContent?.trim()).toBe('Crear páginas');
        expect(el('view-config').querySelector('[data-section="print"] .view-note')?.textContent).toBe('Siempre visible');
    });
});

describe('Settings tabs', () => {
    const saved = {tmdbApiKey: '', igdbClientId: '', igdbClientSecret: '', bhlApiKey: '', bggToken: '', language: ''};
    const names = ['general', 'keys', 'about'];

    function tab(name: string): HTMLButtonElement {
        const node = el('settings-tabs').querySelector<HTMLButtonElement>(`[role="tab"][data-tab="${name}"]`);
        if (!node) throw new Error(`missing tab ${name}`);
        return node;
    }

    function panel(name: string): HTMLElement {
        return el(tab(name).getAttribute('aria-controls') ?? '');
    }

    // shownTab is the selected tab, checking that only its panel shows.
    function shownTab(): string | undefined {
        const selected = names.filter((name) => tab(name).getAttribute('aria-selected') === 'true');
        for (const name of names) expect(panel(name).hidden, name).toBe(!selected.includes(name));
        expect(selected.length).toBe(1);
        return selected[0];
    }

    async function openOn(which?: 'general' | 'keys' | 'about') {
        vi.mocked(GetSettings).mockResolvedValueOnce(saved as never);
        dialog.open(which);
        await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
    }

    afterEach(() => {
        el('settings-close').click();
        vi.mocked(SaveSettings).mockClear();
        delete document.documentElement.dataset.theme;
    });

    it('has General, API keys and About, each labelling its panel', () => {
        const tabs = Array.from(el('settings-tabs').querySelectorAll<HTMLElement>('[role="tab"]'));
        expect(tabs.map((t) => [t.dataset.tab, t.textContent])).toEqual([
            ['general', 'General'],
            ['keys', 'API keys'],
            ['about', 'About'],
        ]);
        expect(el('settings-tabs').getAttribute('role')).toBe('tablist');
        for (const name of names) {
            expect(panel(name).getAttribute('role')).toBe('tabpanel');
            expect(panel(name).getAttribute('aria-labelledby')).toBe(tab(name).id);
        }
        // The main window's tabs are another list.
        expect(el('tabs').contains(tab('general'))).toBe(false);
    });

    it('puts each setting in its tab, and Save, Close and the status below them all', () => {
        for (const id of ['language', 'theme', 'settings-sections', 'view-config']) {
            expect(panel('general').contains(el(id)), id).toBe(true);
        }
        for (const id of ['tmdb-key', 'tmdb-key-toggle', 'igdb-id', 'igdb-secret', 'bhl-key', 'bgg-token']) {
            expect(panel('keys').contains(el(id)), id).toBe(true);
        }
        expect(panel('keys').textContent).toContain('This product uses the TMDB API');
        expect(panel('about')).toBe(el('settings-about'));
        for (const id of ['about-fonts', 'bgg-logo-about']) expect(panel('about').contains(el(id)), id).toBe(true);
        for (const id of ['settings-save', 'settings-close', 'settings-status']) {
            for (const name of names) expect(panel(name).contains(el(id)), `${id} in ${name}`).toBe(false);
            expect(el('settings-dialog').contains(el(id))).toBe(true);
        }
    });

    it('opens on General, whichever tab was shown last', async () => {
        await openOn();
        expect(shownTab()).toBe('general');
        expect(document.activeElement).toBe(el('language'));
        tab('about').click();
        expect(shownTab()).toBe('about');
        el('settings-close').click();

        await openOn();
        expect(shownTab()).toBe('general');
    });

    it('opens on API keys when asked, with the TMDB key focused', async () => {
        await openOn('keys');
        expect(shownTab()).toBe('keys');
        expect(document.activeElement).toBe(el('tmdb-key'));
    });

    it('moves between its tabs with the arrow keys', async () => {
        await openOn();
        tab('general').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true}));
        expect(shownTab()).toBe('keys');
        expect(document.activeElement).toBe(tab('keys'));
        tab('keys').dispatchEvent(new KeyboardEvent('keydown', {key: 'End', bubbles: true, cancelable: true}));
        expect(shownTab()).toBe('about');
    });

    it('keeps unsaved values across tabs and saves every tab at once', async () => {
        await openOn();
        document.querySelector<HTMLButtonElement>('#theme [data-value="light"]')?.click();
        await vi.waitFor(() => expect(el('view-config').querySelector('[data-list="paper"] input[data-item="a5"]')).toBeTruthy());
        el('view-config').querySelector<HTMLInputElement>('[data-list="paper"] input[data-item="a5"]')?.click();
        tab('keys').click();
        el<HTMLInputElement>('tmdb-key').value = 'tmdb';
        el<HTMLInputElement>('bgg-token').value = 'bgg';
        tab('about').click();
        tab('general').click();
        expect(el('theme').querySelector('[aria-checked="true"]')?.getAttribute('data-value')).toBe('light');
        tab('about').click();
        el('settings-save').click();
        await vi.waitFor(() => expect(SaveSettings).toHaveBeenCalledTimes(1));
        expect(vi.mocked(SaveSettings).mock.calls[0][0]).toMatchObject({
            theme: 'light',
            tmdbApiKey: 'tmdb',
            bggToken: 'bgg',
            view: {hidden: {paper: ['a5']}},
        });
        await vi.waitFor(() => expect(el('settings-status').textContent).toBe('Saved'));
        // Saving stays on the tab shown.
        expect(shownTab()).toBe('about');
    });

    it('names the tabs in Spanish', () => {
        setLang('es');
        applyDom(document);
        expect(names.map((name) => tab(name).textContent)).toEqual(['General', 'Claves de API', 'Acerca de']);
    });
});

describe('Settings look', () => {
    const toggles: Array<[toggle: string, input: string]> = [
        ['tmdb-key-toggle', 'tmdb-key'],
        ['igdb-secret-toggle', 'igdb-secret'],
        ['bhl-key-toggle', 'bhl-key'],
        ['bgg-token-toggle', 'bgg-token'],
    ];

    // drawn is whether node holds the icon name, as icons.ts draws it.
    function drawn(node: Element | null | undefined, name: Parameters<typeof icon>[0]): boolean {
        const svg = node?.querySelector(':scope > svg.icon');
        return svg != null && svg.innerHTML === icon(name).innerHTML;
    }

    afterEach(() => {
        el('settings-close').click();
    });

    it('tapes a washi strip to the dialog and heads it with its title', () => {
        const strip = el('settings-dialog').querySelector(':scope > .washi');
        expect(strip?.getAttribute('aria-hidden')).toBe('true');
        expect(el('settings-title').closest('.dialog-head')?.querySelector('[data-icon="sliders"]')?.getAttribute('aria-hidden')).toBe('true');
        expect(el('settings-title').textContent).toBe('Settings');
    });

    it('shows its tabs as notebook index tabs, with Close quiet and Save the main action', () => {
        expect(el('settings-tabs').classList.contains('notebook-tabs')).toBe(true);
        const icons = Array.from(el('settings-tabs').querySelectorAll<HTMLElement>('[role="tab"]'), (tab) => tab.dataset.icon);
        expect(icons).toEqual(['sliders', 'key', 'info']);
        expect(el('settings-close').classList.contains('ghost')).toBe(true);
        expect(el('settings-save').classList.contains('primary')).toBe(true);
    });

    for (const [id, inputId] of toggles) {
        it(`shows and hides ${inputId} with an eye button that says what it does`, async () => {
            dialog.open('keys');
            await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
            const toggle = el<HTMLButtonElement>(id);
            const input = el<HTMLInputElement>(inputId);
            expect(toggle.classList.contains('icon-button')).toBe(true);
            expect(toggle.getAttribute('aria-controls')).toBe(inputId);
            expect(toggle.getAttribute('aria-label')).toBe('Show key');
            expect(toggle.getAttribute('aria-pressed')).toBe('false');
            expect(toggle.title).toBe('Show key');
            expect(toggle.textContent).toBe('');
            expect(drawn(toggle, 'eye')).toBe(true);

            toggle.click();
            expect(input.type).toBe('text');
            expect(toggle.getAttribute('aria-pressed')).toBe('true');
            expect(toggle.getAttribute('aria-label')).toBe('Show key');
            expect(toggle.title).toBe('Hide key');
            expect(drawn(toggle, 'eye-off')).toBe(true);

            // Opening again masks it.
            el('settings-close').click();
            dialog.open('keys');
            await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
            expect(input.type).toBe('password');
            expect(toggle.getAttribute('aria-pressed')).toBe('false');
            expect(drawn(toggle, 'eye')).toBe(true);
        });
    }

    it('names the eye buttons in Spanish', () => {
        const toggle = el<HTMLButtonElement>('tmdb-key-toggle');
        setLang('es');
        applyDom(document);
        expect(toggle.getAttribute('aria-label')).toBe('Mostrar clave');
        expect(toggle.title).toBe('Mostrar clave');
        toggle.click();
        expect(toggle.title).toBe('Ocultar clave');
        toggle.click();
    });

    it('shows the TMDB notice as a soft note', () => {
        const notice = el('settings-panel-keys').querySelector('.notice');
        expect(notice?.textContent).toContain('This product uses the TMDB API');
    });

    it('draws a swatch beside each theme: paper, night journal and half of each', () => {
        const radios = Array.from(el('theme').querySelectorAll<HTMLButtonElement>('[role="radio"]'));
        expect(radios.map((r) => r.querySelector('.theme-swatch')?.className)).toEqual([
            'theme-swatch theme-swatch-system',
            'theme-swatch theme-swatch-light',
            'theme-swatch theme-swatch-dark',
        ]);
        for (const radio of radios) expect(radio.querySelector('.theme-swatch')?.getAttribute('aria-hidden')).toBe('true');
        expect(radios.map((r) => r.textContent)).toEqual(['System', 'Light', 'Dark']);
    });

    it('draws the icon of each section, media type and page kind in the Sections tree', async () => {
        dialog.open();
        await vi.waitFor(() => expect(el('view-config').querySelector('[data-list="pageKind"] input[data-item="moon"]')).toBeTruthy());
        const legendIcon = (section: string) => el('view-config').querySelector(`[data-section="${section}"] > legend .view-section-title`);
        expect(drawn(legendIcon('download'), 'download')).toBe(true);
        expect(drawn(legendIcon('print'), 'printer')).toBe(true);
        expect(drawn(legendIcon('pages'), 'pencil')).toBe(true);
        const item = (list: string, id: string) =>
            el('view-config').querySelector(`[data-list="${list}"] input[data-item="${id}"]`)?.closest('label');
        expect(drawn(item('media', 'books'), 'books')).toBe(true);
        expect(drawn(item('pageKind', 'moon'), 'moon')).toBe(true);
        // Lists without icons, and list titles, show text only.
        expect(item('paper', 'a4')?.querySelector('svg')).toBeNull();
        expect(el('view-config').querySelector('.view-list-title svg')).toBeNull();
        expect(item('media', 'books')?.textContent).toBe('Books');
    });

    it('writes each font name in its own font', async () => {
        dialog.open('about');
        await vi.waitFor(() => expect(el('about-fonts').querySelectorAll('details').length).toBe(fontList.length));
        for (const font of fontList) {
            const name = el('about-fonts').querySelector<HTMLElement>(`details[data-font="${font.id}"] .about-font-name`);
            expect(name?.style.fontFamily, font.id).toBe(fontFamily(font.id));
        }
    });
});
