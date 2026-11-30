import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest';

import {ChooseFolder, ExportPage, FirstRun, GetSettings, ListCovers, Start} from '../wailsjs/go/main/App';
import {main} from '../wailsjs/go/models';
import {BrowserOpenURL, EventsOn} from '../wailsjs/runtime/runtime';
import {has} from './i18n';
import {en} from './i18n/en';
import {es} from './i18n/es';
import {useLanguage} from './language';

// main.ts wires the whole page when imported, so these tests load the real
// markup, stub the Go bindings and the Wails runtime, and drive the page
// through the media type selector.

// builtInBGGToken settles what HasBuiltInBGGToken answers; until a test
// calls it, the answer is pending, as if Go had not replied yet.
// startView is the view GetSettings answers at startup; the last tests start
// the app again with Download hidden, and on the first run (firstRun is what
// FirstRun answers).
const {mediaTypes, builtInBGGToken, startView, firstRun} = vi.hoisted(() => {
    let settle: (has: boolean) => void = () => undefined;
    const answer = new Promise<boolean>((resolve) => {
        settle = resolve;
    });
    return {
        builtInBGGToken: {answer, settle: (has: boolean) => settle(has)},
        startView: {value: undefined as unknown},
        firstRun: {value: false},
        mediaTypes: [
        {id: 'books', label: 'Books', creatorLabel: 'Author', sources: ['Apple Books', 'Open Library', 'Amazon']},
        {id: 'nature', label: 'Nature', creatorLabel: '', sources: ['Wikimedia Commons', 'Biodiversity Heritage Library']},
        {id: 'anime', label: 'Anime', creatorLabel: 'Year'},
        {id: 'manga', label: 'Manga', creatorLabel: 'Year'},
        // A label Go never sends (the json tag has no omitempty), or one
        // that is only blanks, still means "no creator column".
        {id: 'unlabelled', label: 'Unlabelled'},
        {id: 'blank', label: 'Blank', creatorLabel: '  '},
        {id: 'boardgames', label: 'Board games', creatorLabel: 'Year', sources: ['BoardGameGeek']},
        {id: 'podcasts', label: 'Podcasts', creatorLabel: 'Host', sources: ['Apple Podcasts']},
        // Both are best served by TMDB, which needs a key.
        {id: 'movies', label: 'Movies', creatorLabel: 'Year', sources: ['TMDB', 'Wikidata']},
        {id: 'tv', label: 'TV series', creatorLabel: 'Year', sources: ['TMDB', 'IMDb']},
        // Best served by IGDB, which needs credentials.
        {id: 'games', label: 'Games', creatorLabel: 'Year', sources: ['IGDB', 'Steam']},
    ],
    };
});

vi.mock('../wailsjs/go/main/App', async (importOriginal) => {
    const original = await importOriginal<Record<string, unknown>>();
    const stubs: Record<string, unknown> = {};
    for (const name of Object.keys(original)) {
        stubs[name] = vi.fn(async () => undefined);
    }
    stubs.MediaTypes = vi.fn(async () => mediaTypes);
    // Startup reads the language, the theme and the remembered tab options.
    stubs.GetSettings = vi.fn(async () => ({
        language: 'en', theme: 'dark', print: {header: 'Saved header'}, pages: {title: 'Saved title'}, view: startView.value,
    }));
    stubs.DefaultOutputDir = vi.fn(async () => '/covers');
    stubs.HasBuiltInBGGToken = vi.fn(() => builtInBGGToken.answer);
    stubs.FirstRun = vi.fn(async () => firstRun.value);
    for (const name of ['PrintPapers', 'PrintFormats', 'PrintSizes', 'PrintCutModes']) {
        stubs[name] = vi.fn(async () => []);
    }
    // One page kind on one paper, so Make pages can export.
    stubs.PageKinds = vi.fn(async () => [
        {id: 'dotgrid', label: 'Dot grid', usesCut: false, usesTitle: true, defaults: '{"spacing":5}', default: true},
    ]);
    stubs.PrintPapers = vi.fn(async () => [{id: 'a5', label: 'A5', width: 148, height: 210, default: true}]);
    return stubs;
});

// has is spied on, to see which message keys main.ts builds.
vi.mock('./i18n', async (importOriginal) => {
    const original = await importOriginal<typeof import('./i18n')>();
    return {...original, has: vi.fn(original.has)};
});

// lookedUpByMistake are the keys has was asked about that were built from a
// missing ID or code, e.g. "status.code.undefined".
function lookedUpByMistake(calls: Array<[key: string]>): string[] {
    return calls.map(([key]) => key).filter((key) => key.includes('undefined'));
}

vi.mock('../wailsjs/runtime/runtime', () => ({
    EventsOn: vi.fn(() => () => undefined),
    BrowserOpenURL: vi.fn(),
}));

function el<T extends HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node) throw new Error(`missing #${id}`);
    return node as T;
}

// mediaRadio is the media type radio button for id.
function mediaRadio(id: string): HTMLButtonElement {
    const node = el('media-type').querySelector<HTMLButtonElement>(`[role="radio"][data-value="${id}"]`);
    if (!node) throw new Error(`missing media type radio ${id}`);
    return node;
}

function selectType(id: string) {
    mediaRadio(id).click();
}

const handlers = new Map<string, (payload: unknown) => void>();

// handler is the Wails event handler main.ts registered for name.
function handler(name: string): (payload: unknown) => void {
    const found = handlers.get(name);
    if (!found) throw new Error(`no ${name} handler`);
    return found;
}

// finishJob runs a download into outputDir to its end.
async function finishJob(outputDir: string) {
    el<HTMLInputElement>('output-dir').value = outputDir;
    el<HTMLTextAreaElement>('items').value = 'Dune, Frank Herbert';
    vi.mocked(Start).mockResolvedValueOnce([]);
    el('start').click();
    await vi.waitFor(() => expect(el('cancel').hidden).toBe(false));
    handler('job:done')({ok: 1, failed: 0, cancelled: 0});
    await vi.waitFor(() => expect(el('start').hidden).toBe(false));
}

// resetFolders undoes a test's folder changes, which main.ts (imported once)
// would keep: a job into no folder clears the job folder, Print these
// covers then unpins the Print covers folder (it follows the output folder
// again), and the output folder and the mocks are as they started.
async function resetFolders() {
    await finishJob('');
    vi.mocked(ListCovers).mockResolvedValueOnce([]);
    el('print-these').click();
    el('tab-download').click();
    el<HTMLTextAreaElement>('items').value = '';
    el<HTMLInputElement>('output-dir').value = '/covers';
    for (const mock of [Start, ListCovers, ChooseFolder, ExportPage]) vi.mocked(mock).mockReset();
}

// The FirstRun calls of the startup (mock calls are cleared before each
// test).
let firstRunCalls = 0;

beforeAll(async () => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
        this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.open = false;
    };
    const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
    document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
    await import('./main');
    // The Wails event handlers main.ts registered; mock calls are cleared
    // before each test.
    for (const [event, handler] of vi.mocked(EventsOn).mock.calls) {
        handlers.set(event, handler as (payload: unknown) => void);
    }
    await vi.waitFor(() => expect(el('media-type').querySelectorAll('[role="radio"]').length).toBe(mediaTypes.length));
    await vi.waitFor(() => expect(FirstRun).toHaveBeenCalled());
    firstRunCalls = vi.mocked(FirstRun).mock.calls.length;
});

describe('first run', () => {
    it('leaves Settings closed when it is not the first run', () => {
        expect(firstRunCalls).toBe(1);
        expect(el<HTMLDialogElement>('settings-dialog').open).toBe(false);
    });
});

describe('items placeholder', () => {
    const cases: Array<[name: string, type: string, want: string]> = [
        ['a creator column asks for "Title, Author"', 'books', 'Title, Author'],
        ['a host column asks for "Title, Host"', 'podcasts', 'Title, Host'],
        ['an empty creator label asks for a name alone', 'nature', 'Name\nOne per line'],
        ['a missing creator label asks for a name alone', 'unlabelled', 'Name\nOne per line'],
        ['a blank creator label asks for a name alone', 'blank', 'Name\nOne per line'],
    ];
    for (const [name, type, want] of cases) {
        it(name, () => {
            selectType(type);
            expect(el<HTMLTextAreaElement>('items').placeholder.slice(0, want.length)).toBe(want);
        });
    }

    const examples: Array<[type: string, example: string]> = [
        ['anime', 'Frieren, 2023'],
        ['manga', 'Berserk, 1989'],
        ['boardgames', 'Catan, 1995'],
    ];
    for (const [type, example] of examples) {
        it(`gives a "Title, Year" example for ${type}`, () => {
            selectType(type);
            const placeholder = el<HTMLTextAreaElement>('items').placeholder;
            expect(placeholder.startsWith('Title, Year')).toBe(true);
            expect(placeholder).toContain(example);
        });
    }

    it('gives a show and host example for podcasts', () => {
        selectType('podcasts');
        expect(el<HTMLTextAreaElement>('items').placeholder).toContain('The Daily, The New York Times');
    });
});

describe('header', () => {
    afterEach(async () => {
        await useLanguage('en');
    });

    // hasIcon is whether node draws a hidden SVG icon.
    function hasIcon(node: HTMLElement): boolean {
        const svg = node.querySelector('svg');
        return svg !== null && svg.getAttribute('aria-hidden') === 'true';
    }

    it('names its icon-only buttons for screen readers', () => {
        expect(el('settings-open').getAttribute('aria-label')).toBe('Settings');
        expect(el('settings-open').textContent).toBe('');
        expect(hasIcon(el('settings-open'))).toBe(true);
        expect(el('tour-open').getAttribute('aria-label')).toBe('Take the quick tour');
        expect(hasIcon(el('tour-open'))).toBe(true);
    });

    it('gives the header buttons translated tooltips', async () => {
        expect(el('settings-open').title).toBe(en['app.settingsTip']);
        expect(el('tour-open').title).toBe(en['app.tourTip']);
        await useLanguage('es');
        expect(el('settings-open').title).toBe(es['app.settingsTip']);
        expect(el('tour-open').title).toBe(es['app.tourTip']);
        await useLanguage('en');
    });

    it('keeps the quick tour button hidden until the tour exists', () => {
        expect(el('tour-open').hidden).toBe(true);
    });

    it('translates the button names and the subtitle', async () => {
        await useLanguage('es');
        expect(el('settings-open').getAttribute('aria-label')).toBe(es['app.settings']);
        expect(el('tour-open').getAttribute('aria-label')).toBe(es['app.tour']);
        expect(el('app-tagline').textContent).toBe(es['app.tagline']);
        await useLanguage('en');
        expect(el('app-tagline').textContent).toBe(en['app.tagline']);
    });

    it('draws an icon on every section tab, beside its label', async () => {
        for (const id of ['tab-download', 'tab-print', 'tab-pages']) expect(hasIcon(el(id)), id).toBe(true);
        await useLanguage('es');
        expect(el('tab-print').textContent).toBe(es['app.tabPrint']);
        expect(hasIcon(el('tab-print'))).toBe(true);
    });

    it('credits the interface fonts in About, in both languages', async () => {
        expect(el('settings-about').textContent).toContain(en['about.uiFonts']);
        expect(en['about.uiFonts']).toContain('SIL Open Font License');
        await useLanguage('es');
        expect(el('settings-about').textContent).toContain(es['about.uiFonts']);
    });
});

describe('tooltips', () => {
    it('draw one custom bubble for the page', () => {
        expect(document.querySelectorAll('[role="tooltip"]').length).toBe(1);
    });

    it('give every icon-only button of the page a tooltip', () => {
        const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.icon-button, .pager-button'));
        expect(buttons.length).toBeGreaterThanOrEqual(7);
        for (const button of buttons) expect(button.title, button.id).not.toBe('');
    });

    it('give Download covers a hint and its Ctrl+Enter shortcut', async () => {
        expect(el('start').title).toBe(en['download.startTitle']);
        expect(el('start').dataset.shortcut).toBe('Ctrl+Enter');
        await useLanguage('es');
        expect(el('start').title).toBe(es['download.startTitle']);
        await useLanguage('en');
    });

    it('put an info dot beside each hinted label of the markup', async () => {
        for (const id of ['country', 'print-format', 'print-size', 'print-crop', 'print-media']) {
            const control = el(id);
            const dot = control.closest('label')?.querySelector<HTMLButtonElement>('.info-dot');
            expect(dot, id).toBeTruthy();
            expect(dot?.title, id).toBe(control.title);
            expect(dot?.getAttribute('aria-label'), id).toMatch(/^About /);
        }
        await useLanguage('es');
        const dot = el('country').closest('label')?.querySelector<HTMLButtonElement>('.info-dot');
        expect(dot?.title).toBe(es['download.countryTitle']);
        expect(dot?.getAttribute('aria-label')).toBe(es['app.infoAbout'].replace('{label}', es['download.country']));
        await useLanguage('en');
    });
});

describe('tabs', () => {
    const key = (id: string, name: string) =>
        el(id).dispatchEvent(new KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true}));

    afterEach(() => {
        el('tab-download').click();
    });

    it('are named Download, Print covers and Make pages', () => {
        expect(el('tab-download').textContent).toBe('Download');
        expect(el('tab-print').textContent).toBe('Print covers');
        expect(el('tab-pages').textContent).toBe('Make pages');
        expect(el('tab-pages').getAttribute('aria-controls')).toBe('panel-pages');
    });

    it('switch the panel and the app section on click', () => {
        el('tab-print').click();
        expect(el('app').dataset.tab).toBe('print');
        expect(el('panel-print').hidden).toBe(false);
        expect(el('panel-download').hidden).toBe(true);
        expect(el('panel-pages').hidden).toBe(true);
        expect(el('tab-print').getAttribute('aria-selected')).toBe('true');
        expect(el('tab-download').getAttribute('aria-selected')).toBe('false');

        el('tab-pages').click();
        expect(el('app').dataset.tab).toBe('pages');
        expect(el('panel-pages').hidden).toBe(false);
        expect(el('panel-print').hidden).toBe(true);
        expect(el('panel-download').hidden).toBe(true);
        expect(el('tab-pages').getAttribute('aria-selected')).toBe('true');

        el('tab-download').click();
        expect(el('app').dataset.tab).toBe('download');
        expect(el('panel-download').hidden).toBe(false);
        expect(el('panel-print').hidden).toBe(true);
        expect(el('panel-pages').hidden).toBe(true);
    });

    it('wrap across the three tabs with the arrow keys', () => {
        el('tab-download').click();
        key('tab-download', 'ArrowLeft');
        expect(el('app').dataset.tab).toBe('pages');
        expect(document.activeElement).toBe(el('tab-pages'));
        key('tab-pages', 'ArrowRight');
        expect(el('app').dataset.tab).toBe('download');
        key('tab-download', 'ArrowRight');
        expect(el('app').dataset.tab).toBe('print');
        key('tab-print', 'ArrowRight');
        expect(el('app').dataset.tab).toBe('pages');
        key('tab-pages', 'Home');
        expect(el('app').dataset.tab).toBe('download');
        key('tab-download', 'End');
        expect(el('app').dataset.tab).toBe('pages');
        expect(document.activeElement).toBe(el('tab-pages'));
    });

    it('do not start a download with Ctrl+Enter outside the Download tab', () => {
        el<HTMLTextAreaElement>('items').value = 'Dune, Frank Herbert';
        try {
            for (const tab of ['tab-print', 'tab-pages']) {
                el(tab).click();
                window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true}));
                document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true}));
            }
            expect(Start).not.toHaveBeenCalled();
        } finally {
            el<HTMLTextAreaElement>('items').value = '';
        }
    });
});

describe('key tip', () => {
    afterEach(async () => {
        await useLanguage('en');
        selectType('books');
    });

    // Each tip is one dictionary sentence, with the Settings button where
    // {settings} is.
    const sentences: Record<'en' | 'es', Array<[type: string, sentence: string]>> = {
        en: [
            ['movies', 'Tip: add a TMDB API key in Settings for better movie and TV posters.'],
            ['tv', 'Tip: add a TMDB API key in Settings for better movie and TV posters.'],
            ['games', 'Tip: add IGDB credentials in Settings for box art of all games; without them, Steam covers PC games only.'],
            ['nature', 'Tip: add a BHL API key in Settings for more natural-history plates.'],
            ['boardgames', 'Tip: add a BoardGameGeek token in Settings to download board game box art; this build has none built in.'],
        ],
        es: [
            ['movies', 'Consejo: añade una clave de API de TMDB en Ajustes para obtener mejores carteles de películas y series.'],
            ['tv', 'Consejo: añade una clave de API de TMDB en Ajustes para obtener mejores carteles de películas y series.'],
            ['games', 'Consejo: añade credenciales de IGDB en Ajustes para obtener carátulas de todos los juegos; sin ellas, Steam solo tiene portadas de juegos de PC.'],
            ['nature', 'Consejo: añade una clave de API de BHL en Ajustes para obtener más láminas de historia natural.'],
            ['boardgames', 'Consejo: añade un token de BoardGameGeek en Ajustes para descargar carátulas de juegos de mesa; esta versión no incluye ninguno.'],
        ],
    };
    for (const lang of ['en', 'es'] as const) {
        it(`reads as one ${lang} sentence with a working Settings button in place`, async () => {
            await useLanguage(lang);
            for (const [type, sentence] of sentences[lang]) {
                selectType(type);
                expect(el('key-tip').hidden, type).toBe(false);
                expect(el('key-tip').textContent, type).toBe(sentence);
                expect(el('key-tip-settings').parentElement, type).toBe(el('key-tip'));
            }
            el('key-tip-settings').click();
            await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
            expect(el('settings-tab-keys').getAttribute('aria-selected')).toBe('true');
            el('settings-close').click();
        });
    }

    it('follows a language change while it shows', async () => {
        selectType('nature');
        await useLanguage('es');
        expect(el('key-tip').textContent).toBe('Consejo: añade una clave de API de BHL en Ajustes para obtener más láminas de historia natural.');
        await useLanguage('en');
        expect(el('key-tip').textContent).toBe('Tip: add a BHL API key in Settings for more natural-history plates.');
    });

    it('is hidden for a type whose sources need no key', () => {
        selectType('books');
        expect(el('key-tip').hidden).toBe(true);
    });

    // openSettings opens the Settings dialog with saved settings, which
    // reloads them, and closes it again.
    async function openSettings(saved: Record<string, string>) {
        vi.mocked(GetSettings).mockResolvedValueOnce(saved as never);
        el('settings-open').click();
        await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
        await vi.waitFor(() => expect(el<HTMLInputElement>('bgg-token').value).toBe(saved.bggToken ?? ''));
        el('settings-close').click();
    }

    it('suggests a TMDB key for movies and TV series until one is saved', async () => {
        for (const type of ['movies', 'tv']) {
            selectType(type);
            expect(el('key-tip').hidden, type).toBe(false);
        }

        await openSettings({language: 'en', tmdbApiKey: 'saved-key'});
        expect(el('key-tip').hidden).toBe(true);
        selectType('movies');
        expect(el('key-tip').hidden).toBe(true);
        // A key of blanks is no key.
        await openSettings({language: 'en', tmdbApiKey: '  '});
        expect(el('key-tip').hidden).toBe(false);
        selectType('tv');
        expect(el('key-tip').hidden).toBe(false);
        selectType('books');
        expect(el('key-tip').hidden).toBe(true);
    });

    it('opens Settings on the API keys tab, and the header button on General', async () => {
        selectType('movies');
        el('key-tip-settings').click();
        await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
        expect(el('settings-tab-keys').getAttribute('aria-selected')).toBe('true');
        expect(el('settings-panel-keys').hidden).toBe(false);
        el('settings-close').click();

        el('settings-open').click();
        await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
        expect(el('settings-tab-general').getAttribute('aria-selected')).toBe('true');
        expect(el('settings-panel-keys').hidden).toBe(true);
        el('settings-close').click();
        selectType('books');
    });

    // One sequential case: the built-in token answer arrives once, at
    // startup, and cannot be taken back.
    it('asks for a BoardGameGeek token for board games until one is saved or built in', async () => {
        selectType('boardgames');
        expect(el('key-tip').hidden).toBe(false);
        expect(el('key-tip').textContent).toBe('Tip: add a BoardGameGeek token in Settings to download board game box art; this build has none built in.');

        await openSettings({language: 'en', bggToken: 'saved-token'});
        expect(el('key-tip').hidden).toBe(true);
        await openSettings({language: 'en', bggToken: ''});
        expect(el('key-tip').hidden).toBe(false);

        builtInBGGToken.settle(true);
        await vi.waitFor(() => expect(el('key-tip').hidden).toBe(true));
        selectType('books');
        selectType('boardgames');
        expect(el('key-tip').hidden).toBe(true);
    });
});

describe('theme', () => {
    it('applies the saved theme at startup', async () => {
        await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    });
});

describe('remembered options', () => {
    it('reach the Print covers tab at startup', async () => {
        await vi.waitFor(() => expect(el<HTMLInputElement>('print-header').value).toBe('Saved header'));
    });

    it('reach the Make pages tab at startup', async () => {
        await vi.waitFor(() => expect(el<HTMLInputElement>('pages-title').value).toBe('Saved title'));
    });
});

describe('Powered by BGG logo', () => {
    it('shows in the Download tab only while board games are selected', () => {
        selectType('boardgames');
        expect(el('bgg-logo-download').hidden).toBe(false);
        selectType('books');
        expect(el('bgg-logo-download').hidden).toBe(true);
        selectType('nature');
        expect(el('bgg-logo-download').hidden).toBe(true);
    });

    it('links to BoardGameGeek with both theme variants of the official logo', () => {
        const link = el<HTMLAnchorElement>('bgg-logo-download');
        expect(link.href).toBe('https://boardgamegeek.com/');
        expect(link.getAttribute('aria-label')).toBe('Powered by BGG');
        const images = Array.from(link.querySelectorAll('img'));
        expect(images.map((img) => img.className)).toEqual(['bgg-logo-light', 'bgg-logo-dark']);
        expect(images[0].getAttribute('src')).toContain('powered-by-bgg-rgb');
        expect(images[1].getAttribute('src')).toContain('powered-by-bgg-reversed-rgb');
        for (const img of images) expect(img.alt).toBe('Powered by BGG');
    });

    it('opens BoardGameGeek in the system browser', () => {
        const click = new MouseEvent('click', {bubbles: true, cancelable: true});
        el('bgg-logo-download').dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        expect(BrowserOpenURL).toHaveBeenCalledWith('https://boardgamegeek.com/');
    });
});

describe('media type', () => {
    it('is a radio group in the Download panel', () => {
        const group = el('media-type');
        expect(group.getAttribute('role')).toBe('radiogroup');
        expect(el('panel-download').contains(group)).toBe(true);
    });

    it('checks the clicked type and updates the placeholder', () => {
        selectType('nature');
        expect(mediaRadio('nature').getAttribute('aria-checked')).toBe('true');
        expect(mediaRadio('books').getAttribute('aria-checked')).toBe('false');
        expect(el<HTMLTextAreaElement>('items').placeholder.startsWith('Name')).toBe(true);
    });

    it('moves the selection with the arrow keys', () => {
        selectType('books');
        mediaRadio('books').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true}));
        expect(mediaRadio('nature').getAttribute('aria-checked')).toBe('true');
        expect(el('key-tip').hidden).toBe(false);
        mediaRadio('nature').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true, cancelable: true}));
        expect(mediaRadio('books').getAttribute('aria-checked')).toBe('true');
        expect(el('key-tip').hidden).toBe(true);
    });

    it('sets what the print cards are for', () => {
        selectType('anime');
        el('tab-print').click();
        expect(el<HTMLSelectElement>('print-media').value).toBe('anime');
        el('tab-download').click();
        selectType('manga');
        el('tab-print').click();
        expect(el<HTMLSelectElement>('print-media').value).toBe('manga');
        el('tab-download').click();
    });
});

describe('sources line', () => {
    afterEach(async () => {
        await useLanguage('en');
    });

    const cases: Array<[type: string, want: string]> = [
        ['books', 'Sources tried in order: Apple Books, Open Library, Amazon'],
        ['nature', 'Sources tried in order: Wikimedia Commons, Biodiversity Heritage Library'],
    ];
    for (const [type, want] of cases) {
        it(`lists the ${type} sources under the media types`, () => {
            selectType(type);
            expect(el('sources').hidden).toBe(false);
            expect(el('sources').textContent).toBe(want);
        });
    }

    it('is hidden for a type without sources', () => {
        selectType('anime');
        expect(el('sources').hidden).toBe(true);
    });

    it('follows the language', async () => {
        selectType('books');
        await useLanguage('es');
        expect(el('sources').textContent).toBe('Fuentes consultadas por orden: Apple Books, Open Library, Amazon');
    });
});

describe('print these covers', () => {
    afterEach(resetFolders);

    it('sits in the download footer after Open folder', () => {
        const link = el('print-these');
        expect(link.closest('footer')).toBe(el('open-folder').closest('footer'));
        expect(el('open-folder').compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(link.textContent).toBe('Print these covers');
    });

    it('shows the finished job\'s folder in Print covers', async () => {
        // A folder picked in Print covers earlier.
        vi.mocked(ChooseFolder).mockResolvedValueOnce('/elsewhere');
        el('tab-print').click();
        el('print-browse').click();
        await vi.waitFor(() => expect(el<HTMLInputElement>('print-dir').value).toBe('/elsewhere'));
        el('tab-download').click();

        // A download into /job, whose output folder is changed afterwards.
        await finishJob('/job');
        el<HTMLInputElement>('output-dir').value = '/other';

        vi.mocked(ListCovers).mockClear();
        el('print-these').click();
        expect(el('app').dataset.tab).toBe('print');
        expect(el<HTMLInputElement>('print-dir').value).toBe('/job');
        expect(ListCovers).toHaveBeenCalledWith('/job');
    });

    it('switches to the Print covers tab', () => {
        el('print-these').click();
        expect(el('app').dataset.tab).toBe('print');
        expect(el('panel-print').hidden).toBe(false);
        expect(el('panel-download').hidden).toBe(true);
        expect(el('tab-print').getAttribute('aria-selected')).toBe('true');
    });
});

describe('make pages', () => {
    afterEach(resetFolders);

    // exportDir exports from Make pages, cancelling the save dialog, and
    // returns the folder the dialog starts in.
    async function exportDir(): Promise<string> {
        vi.mocked(ExportPage).mockClear();
        vi.mocked(ExportPage).mockResolvedValueOnce('');
        el('tab-pages').click();
        await vi.waitFor(() => expect(el<HTMLButtonElement>('pages-export').disabled).toBe(false));
        el('pages-export').click();
        await vi.waitFor(() => expect(ExportPage).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => expect(el<HTMLButtonElement>('pages-export').disabled).toBe(false));
        return vi.mocked(ExportPage).mock.calls[0][1];
    }

    it('starts the save dialog in the folder Print covers shows', async () => {
        vi.mocked(ChooseFolder).mockResolvedValueOnce('/prints');
        el('tab-print').click();
        el('print-browse').click();
        await vi.waitFor(() => expect(el<HTMLInputElement>('print-dir').value).toBe('/prints'));
        expect(await exportDir()).toBe('/prints');
    });

    it('starts the save dialog in the output folder when Print covers shows that', async () => {
        el<HTMLInputElement>('output-dir').value = '/out';
        expect(await exportDir()).toBe('/out');
    });
});

describe('view', () => {
    const radios = () => Array.from(el('media-type').querySelectorAll<HTMLElement>('[role="radio"]'), (r) => r.dataset.value);
    const checkedType = () => el('media-type').querySelector<HTMLElement>('[aria-checked="true"]')?.dataset.value;

    // saveView saves the settings with Go answering view once they are
    // saved, as the Settings dialog does.
    async function saveView(view: unknown) {
        vi.mocked(GetSettings).mockResolvedValueOnce({language: 'en'} as never);
        el('settings-open').click();
        await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
        vi.mocked(GetSettings).mockResolvedValueOnce({language: 'en', view} as never);
        el('settings-save').click();
        await vi.waitFor(() => expect(el('settings-status').textContent).toBe('Saved'));
        el('settings-close').click();
    }

    afterEach(async () => {
        await saveView(undefined);
        el('tab-download').click();
    });

    it('hides Download and media types once saved, moving to Print covers', async () => {
        el('tab-download').click();
        selectType('books');
        await saveView({hiddenSections: ['download'], hidden: {media: ['books', 'nature']}});
        expect(el('tab-download').hidden).toBe(true);
        expect(el('app').dataset.tab).toBe('print');
        expect(el('panel-download').hidden).toBe(true);
        expect(el('panel-print').hidden).toBe(false);
        expect(radios()).toEqual(mediaTypes.map((t) => t.id).filter((id) => id !== 'books' && id !== 'nature'));
        // The chosen type is hidden: the first shown one, with its sources.
        expect(checkedType()).toBe('anime');
        expect(el('sources').hidden).toBe(true);
        // Print covers keeps every media type for its cards.
        expect(el<HTMLSelectElement>('print-media').options.length).toBe(mediaTypes.length);
    });

    it('keeps the chosen media type while it is shown', async () => {
        el('tab-download').click();
        selectType('podcasts');
        await saveView({hidden: {media: ['books']}});
        expect(el('app').dataset.tab).toBe('download');
        expect(checkedType()).toBe('podcasts');
        expect(el('sources').textContent).toContain('Apple Podcasts');
    });

    it('shows Download and every media type again', async () => {
        await saveView({hiddenSections: ['download'], hidden: {media: ['books']}});
        await saveView(undefined);
        expect(el('tab-download').hidden).toBe(false);
        expect(radios()).toEqual(mediaTypes.map((t) => t.id));
        el('tab-download').click();
        expect(el('panel-download').hidden).toBe(false);
    });

    it('skips a hidden tab with the arrow keys and Ctrl+Enter does not start', async () => {
        await saveView({hiddenSections: ['download']});
        el('tab-print').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true}));
        expect(el('app').dataset.tab).toBe('pages');
        el('tab-pages').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true}));
        expect(el('app').dataset.tab).toBe('print');
        el<HTMLTextAreaElement>('items').value = 'Dune, Frank Herbert';
        vi.mocked(Start).mockClear();
        try {
            document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true}));
            expect(Start).not.toHaveBeenCalled();
        } finally {
            el<HTMLTextAreaElement>('items').value = '';
        }
    });

    it('hides the Make pages tab and its kinds', async () => {
        el('tab-pages').click();
        await saveView({hiddenSections: ['pages']});
        expect(el('tab-pages').hidden).toBe(true);
        // Download comes first.
        expect(el('app').dataset.tab).toBe('download');
    });
});

describe('tooltips', () => {
    afterEach(async () => {
        await useLanguage('en');
    });

    // The markup carries the message key alone, so the English text lives in
    // the dictionary only.
    it('are not written in English in the markup next to their message key', () => {
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        const markup = new DOMParser().parseFromString(html, 'text/html');
        expect(markup.querySelectorAll('[data-i18n-title]').length).toBeGreaterThan(0);
        const both = Array.from(markup.querySelectorAll('[title][data-i18n-title]'), (node) => node.id);
        expect(both).toEqual([]);
    });

    // English is the start language here, so the first case checks what
    // startup applied.
    for (const [lang, messages] of [['en', en], ['es', es]] as const) {
        it(`show the ${lang} dictionary text`, async () => {
            await useLanguage(lang);
            const catalog: Record<string, string> = messages;
            const titled = Array.from(document.querySelectorAll<HTMLElement>('[data-i18n-title]'));
            expect(titled.length).toBeGreaterThan(0);
            for (const node of titled) {
                expect(node.title, node.id).toBe(catalog[node.dataset.i18nTitle ?? '']);
            }
        });
    }
});

describe('failed items', () => {
    afterEach(resetFolders);

    // failed is the job:item event of the first item failing with code.
    function failed(code: string | undefined) {
        return {index: 0, title: 'Dune', creator: 'Frank Herbert', status: 'failed', path: '', source: '', matched: '', code, error: 'boom'};
    }

    it('show the translated reason, or Go\'s error without a code, and build no key from a missing code', async () => {
        el<HTMLInputElement>('output-dir').value = '/covers';
        el<HTMLTextAreaElement>('items').value = 'Dune, Frank Herbert';
        vi.mocked(Start).mockResolvedValueOnce([new main.ItemView({index: 0, title: 'Dune', creator: 'Frank Herbert'})]);
        el('start').click();
        await vi.waitFor(() => expect(el('results').children.length).toBe(1));
        const detail = () => el('results').querySelector('.result-detail')?.textContent;

        vi.mocked(has).mockClear();
        handler('job:item')(failed(undefined));
        expect(detail()).toBe('boom');
        handler('job:item')(failed(''));
        expect(detail()).toBe('boom');
        expect(lookedUpByMistake(vi.mocked(has).mock.calls)).toEqual([]);
        handler('job:item')(failed('not_found'));
        expect(detail()).toBe('Not found');

        handler('job:done')({ok: 0, failed: 1, cancelled: 0});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
    });
});

// Last: these start the app again, with Download hidden in the saved view.
describe('startup with Download hidden', () => {
    let app: typeof import('../wailsjs/go/main/App');
    // The folders Print covers listed while starting (mock calls are
    // cleared before each test).
    let listed: string[] = [];

    beforeAll(async () => {
        vi.resetModules();
        startView.value = {hiddenSections: ['download'], hidden: {media: ['books']}};
        app = await import('../wailsjs/go/main/App');
        vi.mocked(app.ListCovers).mockClear();
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
        await import('./main');
        await vi.waitFor(() => expect(el('media-type').querySelectorAll('[role="radio"]').length).toBe(mediaTypes.length - 1));
        await vi.waitFor(() => expect(app.ListCovers).toHaveBeenCalled());
        listed = vi.mocked(app.ListCovers).mock.calls.map(([dir]) => dir);
    });

    it('opens on Print covers, in the output folder', async () => {
        expect(el('app').dataset.tab).toBe('print');
        expect(el('tab-download').hidden).toBe(true);
        expect(el('panel-download').hidden).toBe(true);
        expect(el('panel-print').hidden).toBe(false);
        expect(el('tab-print').getAttribute('aria-selected')).toBe('true');
        // Once, in the output folder: not before it is known.
        expect(listed).toEqual(['/covers']);
        expect(el<HTMLInputElement>('print-dir').value).toBe('/covers');
    });

    it('offers only the shown media types', () => {
        expect(el('media-type').querySelector('[data-value="books"]')).toBeNull();
        expect(el('media-type').querySelector('[aria-checked="true"]')?.getAttribute('data-value')).toBe('nature');
    });
});

// Last: these start the app again on its first run on this computer.
describe('startup on the first run', () => {
    let app: typeof import('../wailsjs/go/main/App');

    // startAgain starts the app again, with FirstRun answering answer.
    async function startAgain(answer: () => Promise<boolean>) {
        vi.resetModules();
        startView.value = undefined;
        app = await import('../wailsjs/go/main/App');
        vi.mocked(app.FirstRun).mockImplementation(answer);
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
        await import('./main');
        await vi.waitFor(() => expect(el('media-type').querySelectorAll('[role="radio"]').length).toBe(mediaTypes.length));
        await vi.waitFor(() => expect(app.FirstRun).toHaveBeenCalledTimes(1));
    }

    it('opens Settings on General', async () => {
        await startAgain(async () => true);
        await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
        expect(el('settings-tab-general').getAttribute('aria-selected')).toBe('true');
        expect(el('settings-panel-general').hidden).toBe(false);
        el('settings-close').click();
    });

    it('starts normally when FirstRun fails', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await startAgain(async () => {
            throw new Error('boom');
        });
        await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('boom')));
        expect(el<HTMLDialogElement>('settings-dialog').open).toBe(false);
        // Startup got to its end: the item list has the focus.
        expect(document.activeElement).toBe(el('items'));
        warn.mockRestore();
    });
});

// Last: this starts the app again, with the media types unreadable.
describe('startup when the media types cannot be read', () => {
    it('shows the error and names no media type, building no key from a missing one', async () => {
        vi.resetModules();
        startView.value = undefined;
        const app = await import('../wailsjs/go/main/App');
        vi.mocked(app.MediaTypes).mockRejectedValueOnce(new Error('no media types'));
        const i18n = await import('./i18n');
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
        await import('./main');
        await vi.waitFor(() => expect(app.FirstRun).toHaveBeenCalledTimes(1));
        expect(el('banner-text').textContent).toBe('no media types');
        expect(el('sample-csv').textContent).toBe('Sample CSV');
        expect(lookedUpByMistake(vi.mocked(i18n.has).mock.calls)).toEqual([]);
    });
});
