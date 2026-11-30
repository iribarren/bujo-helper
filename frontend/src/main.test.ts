import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest';

import {Cancel, ChooseFolder, ExportPDF, ExportPage, FirstRun, GetSettings, ImportCSVPath, ListCovers, MarkTourSeen, OpenFolder, RetryItem, Start} from '../wailsjs/go/main/App';
import {main} from '../wailsjs/go/models';
import {BrowserOpenURL, EventsOn, OnFileDrop} from '../wailsjs/runtime/runtime';
import {has} from './i18n';
import {en} from './i18n/en';
import {es} from './i18n/es';
import {useLanguage} from './language';
import {clearToasts, showToast} from './toast';

// main.ts wires the whole page when imported, so these tests load the real
// markup, stub the Go bindings and the Wails runtime, and drive the page
// through the media type selector.

// builtInBGGToken settles what HasBuiltInBGGToken answers; until a test
// calls it, the answer is pending, as if Go had not replied yet.
// startView is the view GetSettings answers at startup; the last tests start
// the app again with Download hidden, and on the first run (firstRun is what
// FirstRun answers). tourSeen is whether the quick tour was seen (the tests
// start the app with it seen, so it does not open on its own).
const {mediaTypes, builtInBGGToken, startView, firstRun, tourSeen} = vi.hoisted(() => {
    let settle: (has: boolean) => void = () => undefined;
    const answer = new Promise<boolean>((resolve) => {
        settle = resolve;
    });
    return {
        builtInBGGToken: {answer, settle: (has: boolean) => settle(has)},
        startView: {value: undefined as unknown},
        firstRun: {value: false},
        tourSeen: {value: true},
        mediaTypes: [
        {id: 'books', label: 'Books', creatorLabel: 'Author', sources: ['Apple Books', 'Open Library', 'Amazon'],
            samples: ['Dune, Frank Herbert', 'Guns, Germs, and Steel, Jared Diamond', 'The Hobbit, J.R.R. Tolkien']},
        {id: 'nature', label: 'Nature', creatorLabel: '', sources: ['Wikimedia Commons', 'Biodiversity Heritage Library'],
            samples: ['Robin', 'Oak']},
        {id: 'anime', label: 'Anime', creatorLabel: 'Year', samples: ['Frieren, 2023']},
        {id: 'manga', label: 'Manga', creatorLabel: 'Year', samples: ['Berserk, 1989', 'Vagabond, 1998']},
        // A label Go never sends (the json tag has no omitempty), or one
        // that is only blanks, still means "no creator column".
        {id: 'unlabelled', label: 'Unlabelled'},
        {id: 'blank', label: 'Blank', creatorLabel: '  '},
        {id: 'boardgames', label: 'Board games', creatorLabel: 'Year', sources: ['BoardGameGeek'], samples: ['Catan, 1995']},
        {id: 'podcasts', label: 'Podcasts', creatorLabel: 'Host', sources: ['Apple Podcasts'],
            samples: ['The Daily, The New York Times']},
        // Both are best served by TMDB, which needs a key.
        {id: 'movies', label: 'Movies', creatorLabel: 'Year', sources: ['TMDB', 'Wikidata']},
        {id: 'tv', label: 'TV series', creatorLabel: 'Year', sources: ['TMDB', 'IMDb'], samples: ['Breaking Bad, 2008']},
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
        tourSeen: tourSeen.value,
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
    OnFileDrop: vi.fn(),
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
// The file drop handler main.ts gave OnFileDrop, and whether it asked for
// drop targets only.
let dropFiles: (x: number, y: number, paths: string[]) => void = () => undefined;
let dropUsesTarget: boolean | undefined;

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
    const [drop] = vi.mocked(OnFileDrop).mock.calls;
    if (drop) [dropFiles, dropUsesTarget] = drop;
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

    it('shows the quick tour button', () => {
        expect(el('tour-open').hidden).toBe(false);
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

    it('draws the Settings title and tab icons, keeping them through a language change', async () => {
        const head = el('settings-title').closest('.dialog-head') as HTMLElement;
        expect(hasIcon(head.querySelector<HTMLElement>('.dialog-icon')!)).toBe(true);
        for (const id of ['settings-tab-general', 'settings-tab-keys', 'settings-tab-about']) expect(hasIcon(el(id)), id).toBe(true);
        await useLanguage('es');
        expect(el('settings-tab-keys').textContent).toBe(es['settings.tabKeys']);
        expect(hasIcon(el('settings-tab-keys'))).toBe(true);
        expect(el('tmdb-key-toggle').getAttribute('aria-label')).toBe(es['settings.showKey']);
        expect(el('settings-panel-keys').querySelector('.notice')?.textContent).toBe(es['settings.tmdbNotice']);
        expect(hasIcon(el('settings-panel-keys').querySelector<HTMLElement>('.notice')!)).toBe(true);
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
        // Format has none: each tile has its own tooltip. Cover size is a
        // segmented control over a hidden select, in a .field, not a label.
        for (const id of ['country', 'print-size', 'print-crop', 'print-media']) {
            const control = el(id);
            const dot = control.closest('.field')?.querySelector<HTMLButtonElement>('.info-dot');
            expect(dot, id).toBeTruthy();
            expect(dot?.title, id).toBe(control.title);
            expect(dot?.getAttribute('aria-label'), id).toMatch(/^About /);
        }
        await useLanguage('es');
        const dot = el('country').closest('label')?.querySelector<HTMLButtonElement>('.info-dot');
        expect(dot?.title).toBe(es['download.countryTitle']);
        expect(dot?.getAttribute('aria-label')).toBe(es['app.infoAbout'].replace('{label}', es['download.editionCountry']));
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
        ['books', 'Looks in Apple Books, Open Library, Amazon, in that order.'],
        ['nature', 'Looks in Wikimedia Commons, Biodiversity Heritage Library, in that order.'],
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
        expect(el('sources').textContent).toBe('Busca en Apple Books, Open Library, Amazon, por este orden.');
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

    it('draw the pager chevrons and the Save PDF printer as icons', () => {
        for (const id of ['pages-prev', 'pages-next', 'pages-export']) {
            expect(el(id).querySelector(':scope > svg.icon'), id).not.toBeNull();
        }
        expect(el('pages-export').textContent).toBe(en['print.savePdf']);
    });

    it('save the PDF with Ctrl+P on Make pages only', () => {
        const button = el<HTMLButtonElement>('pages-export');
        const click = vi.fn();
        const was = button.disabled;
        button.addEventListener('click', click);
        const ctrlP = () => {
            const key = new KeyboardEvent('keydown', {key: 'p', ctrlKey: true, bubbles: true, cancelable: true});
            document.body.dispatchEvent(key);
            return key;
        };
        try {
            el('tab-pages').click();
            button.disabled = false;
            expect(ctrlP().defaultPrevented).toBe(true);
            expect(click).toHaveBeenCalledTimes(1);
            // Disabled while saving: the key is still kept from the webview.
            button.disabled = true;
            expect(ctrlP().defaultPrevented).toBe(true);
            expect(click).toHaveBeenCalledTimes(1);
            el('tab-download').click();
            button.disabled = false;
            expect(ctrlP().defaultPrevented).toBe(false);
            expect(click).toHaveBeenCalledTimes(1);
        } finally {
            button.removeEventListener('click', click);
            button.disabled = was;
            el('tab-download').click();
        }
    });

    it('translate the rail heading, pager tips, true-size note and Save PDF', async () => {
        const texts = () => [
            el('pages-kinds-label').textContent, el('pages-prev').title, el('pages-next').title,
            el('pages-print-note').textContent, el('pages-export').textContent, el('pages-export').title,
        ];
        expect(texts()).toEqual([en['pages.kinds'], en['preview.prev'], en['preview.next'], en['pages.printNote'], en['print.savePdf'], en['print.savePdfTitle']]);
        await useLanguage('es');
        try {
            expect(texts()).toEqual([es['pages.kinds'], es['preview.prev'], es['preview.next'], es['pages.printNote'], es['print.savePdf'], es['print.savePdfTitle']]);
        } finally {
            await useLanguage('en');
        }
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
        expect(detail()).toBe('No match yet. Check the spelling.');

        handler('job:done')({ok: 0, failed: 1, cancelled: 0});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
    });
});

describe('download steps', () => {
    afterEach(async () => {
        await useLanguage('en');
        el<HTMLTextAreaElement>('items').value = '';
        el('items').dispatchEvent(new Event('input'));
    });

    const headings = () => Array.from(el('panel-download').querySelectorAll('.step-heading'), (node) => ({
        badge: node.querySelector('.step-badge')?.textContent,
        hidden: node.querySelector('.step-badge')?.getAttribute('aria-hidden'),
        text: node.textContent?.replace(/^\d/, ''),
    }));

    it('number the three input steps, in both languages', async () => {
        expect(headings()).toEqual([
            {badge: '1', hidden: 'true', text: 'What are you collecting?'},
            {badge: '2', hidden: 'true', text: 'Write your list'},
            {badge: '3', hidden: 'true', text: 'Where should they go?'},
        ]);
        const badges = Array.from(el('panel-download').querySelectorAll('.step-badge'), (node) => node.className);
        expect(badges).toEqual(['step-badge', 'step-badge butter', 'step-badge sage']);
        await useLanguage('es');
        expect(headings().map((h) => h.text)).toEqual([es['download.stepCollect'], es['download.stepList'], es['download.stepWhere']]);
    });

    it('name the media type group after the first step', () => {
        const name = document.getElementById(el('media-type').getAttribute('aria-labelledby') ?? '');
        expect(name?.textContent).toBe('What are you collecting?');
    });

    it('show each media type as a chip with its icon, none for an unknown id', () => {
        for (const id of ['books', 'nature', 'podcasts']) {
            const chip = mediaRadio(id);
            expect(chip.classList.contains('chip'), id).toBe(true);
            expect(chip.querySelector(':scope > svg.icon'), id).not.toBeNull();
        }
        expect(mediaRadio('books').textContent).toBe('Books');
        expect(mediaRadio('unlabelled').querySelector('svg')).toBeNull();
        expect(mediaRadio('unlabelled').textContent).toBe('Unlabelled');
    });

    it('say the list format from the creator label', async () => {
        selectType('books');
        expect(el('list-format').textContent).toBe('One per line: Title, Author');
        expect(el('list-format').querySelector('strong')?.textContent).toBe('Title, Author');
        selectType('nature');
        expect(el('list-format').textContent).toBe('One per line: Name');
        await useLanguage('es');
        selectType('books');
        expect(el('list-format').textContent).toBe('Uno por línea: Título, Autor');
    });

    it('show the count as a pill under the lined list', () => {
        expect(el('count').classList.contains('count-pill')).toBe(true);
        expect(el('items').classList.contains('lined')).toBe(true);
        expect(el('count').textContent).toBe('0 items');
    });

    it('pluralise the start button from the item count, keeping its icon', async () => {
        const label = () => el('start').textContent;
        const type = (text: string) => {
            el<HTMLTextAreaElement>('items').value = text;
            el('items').dispatchEvent(new Event('input'));
        };
        expect(label()).toBe('Download covers');
        type('Dune, Frank Herbert');
        expect(label()).toBe('Download 1 cover');
        type('Dune, Frank Herbert\n# note\nEmma, Jane Austen\nCirce');
        expect(label()).toBe('Download 3 covers');
        expect(el('start').querySelector(':scope > svg.icon')).not.toBeNull();
        expect(el('start').title).toBe(en['download.startTitle']);
        await useLanguage('es');
        expect(label()).toBe('Descargar 3 portadas');
    });

    it('say existing files are never overwritten', () => {
        expect(el('panel-download').querySelector('.actions .download-note')?.textContent)
            .toBe('Existing files are never overwritten.');
    });

    it('show the folder with an icon and a Change button, and the edition country', async () => {
        expect(el('output-dir').closest('.folder-field')?.querySelector('svg.icon')).not.toBeNull();
        expect(el('browse').textContent).toBe('Change…');
        const caption = el('country').closest('label')?.querySelector('[data-i18n]');
        expect(caption?.textContent).toBe('Edition country');
        await useLanguage('es');
        expect(el('browse').textContent).toBe(es['download.change']);
        expect(caption?.textContent).toBe(es['download.editionCountry']);
    });
});

describe('download results', () => {
    afterEach(async () => {
        await useLanguage('en');
        await resetFolders();
    });

    const views = [
        new main.ItemView({index: 0, title: 'Dune', creator: 'Frank Herbert'}),
        new main.ItemView({index: 1, title: 'Circe', creator: 'Madeline Miller'}),
        new main.ItemView({index: 2, title: 'Emma', creator: ''}),
        new main.ItemView({index: 3, title: 'Robin', creator: ''}),
    ];

    async function startJob() {
        el<HTMLInputElement>('output-dir').value = '/covers';
        el<HTMLTextAreaElement>('items').value = 'Dune, Frank Herbert\nCirce, Madeline Miller\nEmma\nRobin';
        vi.mocked(Start).mockResolvedValueOnce(views);
        el('start').click();
        await vi.waitFor(() => expect(el('results').children.length).toBe(4));
    }

    function item(index: number, status: string, extra: Record<string, string> = {}) {
        const v = views[index];
        return {index, title: v.title, creator: v.creator, status, path: '', source: '', matched: '', code: '', error: '', ...extra};
    }

    const row = (index: number) => el('results').children[index] as HTMLLIElement;
    const sticker = (index: number) => row(index).querySelector<HTMLElement>('.sticker');
    const thumb = (index: number) => row(index).querySelector<HTMLElement>('.result-thumb');

    it('sit in a "Your haul" card with two washi strips', () => {
        const card = el('results').closest('.haul');
        expect(card?.querySelector('h2')?.textContent).toBe('Your haul');
        const strips = Array.from(card?.querySelectorAll(':scope > .washi') ?? [], (node) => [node.className, node.getAttribute('aria-hidden')]);
        expect(strips).toEqual([['washi washi-lavender', 'true'], ['washi washi-butter tilt-right', 'true']]);
    });

    it('count progress in words and on an accessible progress bar', async () => {
        await startJob();
        const bar = el('progress-bar').parentElement!;
        expect(bar.getAttribute('role')).toBe('progressbar');
        expect(bar.getAttribute('aria-label')).toBe('Download progress');
        expect([bar.getAttribute('aria-valuemin'), bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax')]).toEqual(['0', '0', '4']);
        expect(el('progress-text').textContent).toBe('0 of 4 done');
        handler('job:item')(item(0, 'ok', {path: '/covers/Dune.jpg', source: 'Apple Books', thumbUrl: '/thumbs?path=%2Fcovers%2FDune.jpg'}));
        expect(bar.getAttribute('aria-valuenow')).toBe('1');
        expect(el('progress-text').textContent).toBe('1 of 4 done');
        await useLanguage('es');
        expect(el('progress-text').textContent).toBe('1 de 4 hechas');
        handler('job:done')({ok: 1, failed: 0, cancelled: 3});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
    });

    it('show a sticker, a cover slot and a detail line per status', async () => {
        await startJob();
        for (let i = 0; i < 4; i++) {
            expect(sticker(i)?.className).toBe('status sticker sticker-busy');
            expect(sticker(i)?.textContent).toBe('Searching...');
            expect(sticker(i)?.querySelector('.busy-dots')?.getAttribute('aria-hidden')).toBe('true');
            expect(sticker(i)?.getAttribute('aria-label')).toBe('pending');
            expect(thumb(i)?.className).toBe('result-thumb');
            expect(thumb(i)?.children).toHaveLength(0);
        }
        expect(row(0).querySelector('.result-title')?.textContent).toBe('Dune');
        expect(row(0).querySelector('.result-detail')?.textContent).toBe('Frank Herbert');
        expect(row(2).querySelector('.result-detail')?.textContent).toBe('Waiting…');

        handler('job:item')(item(0, 'ok', {path: '/covers/Dune.jpg', source: 'Apple Books', matched: 'Dune (1965)', thumbUrl: '/thumbs?path=%2Fcovers%2FDune.jpg'}));
        handler('job:item')(item(1, 'failed', {code: 'not_found', error: 'no match'}));
        handler('job:item')(item(2, 'ok', {path: '/covers/Emma.jpg', source: 'Open Library', thumbUrl: '/thumbs?path=%2Fcovers%2FEmma.jpg'}));
        handler('job:item')(item(3, 'cancelled', {code: 'cancelled'}));

        expect(row(0).className).toBe('result ok');
        expect(sticker(0)?.className).toBe('status sticker sticker-ok');
        expect(sticker(0)?.textContent).toBe('Saved');
        expect(sticker(0)?.getAttribute('aria-label')).toBe('downloaded');
        expect(row(0).querySelector('.result-detail')?.textContent).toBe('Frank Herbert · from Apple Books');
        expect(row(0).querySelector<HTMLElement>('.result-detail')?.title).toBe('Matched: Dune (1965)\n/covers/Dune.jpg');
        const img = thumb(0)?.querySelector('img');
        expect(img?.getAttribute('src')).toBe('/thumbs?path=%2Fcovers%2FDune.jpg');
        expect(img?.getAttribute('alt')).toBe('');
        expect(img?.getAttribute('loading')).toBe('lazy');
        expect(thumb(0)?.getAttribute('aria-hidden')).toBe('true');
        expect(row(2).querySelector('.result-detail')?.textContent).toBe('from Open Library');

        expect(row(1).className).toBe('result failed');
        expect(sticker(1)?.className).toBe('status sticker sticker-failed');
        expect(sticker(1)?.textContent).toBe('No match');
        expect(sticker(1)?.getAttribute('aria-label')).toBe('failed');
        expect(thumb(1)?.className).toBe('result-thumb missing');
        expect(thumb(1)?.querySelector('svg.icon')).not.toBeNull();
        expect(thumb(1)?.querySelector('img')).toBeNull();

        expect(sticker(3)?.className).toBe('status sticker sticker-stopped');
        expect(sticker(3)?.textContent).toBe('Stopped');
        expect(thumb(3)?.className).toBe('result-thumb');
        expect(thumb(3)?.children).toHaveLength(0);

        // A thumbnail that cannot load leaves the paper slot, also after a
        // language change redraws the rows.
        thumb(2)?.querySelector('img')?.dispatchEvent(new Event('error'));
        expect(thumb(2)?.children).toHaveLength(0);
        await useLanguage('es');
        expect(thumb(2)?.children).toHaveLength(0);
        expect(thumb(0)?.querySelector('img')).toBe(img);
        expect(sticker(0)?.textContent).toBe(es['sticker.ok']);
        expect(sticker(1)?.textContent).toBe(es['sticker.not_found']);
        expect(row(0).querySelector('.result-detail')?.textContent).toBe('Frank Herbert · de Apple Books');

        handler('job:done')({ok: 2, failed: 1, cancelled: 1});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
    });

    it('label a failure without a match code as failed, with a paper slot for an ok item without a thumbnail', async () => {
        await startJob();
        handler('job:item')(item(0, 'failed', {error: 'boom'}));
        handler('job:item')(item(1, 'ok', {path: '/covers/Circe.jpg', source: 'Amazon'}));
        expect(sticker(0)?.textContent).toBe('Failed');
        expect(thumb(0)?.className).toBe('result-thumb missing');
        expect(thumb(1)?.children).toHaveLength(0);
        handler('job:done')({ok: 1, failed: 1, cancelled: 2});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
    });

    it('offer Open folder with an icon and Print these covers as a soft button with an arrow after it', async () => {
        expect(el('open-folder').querySelector(':scope > svg.icon')).not.toBeNull();
        expect(el('open-folder').textContent).toBe('Open folder');
        expect(el('print-these').classList.contains('soft')).toBe(true);
        expect(el('print-these').lastElementChild?.matches('svg.icon')).toBe(true);
        expect(el('print-these').querySelectorAll('svg.icon')).toHaveLength(1);
        expect(el('print-these').textContent).toBe('Print these covers');
        await useLanguage('es');
        expect(el('print-these').textContent).toBe(es['download.printThese']);
        expect(el('print-these').lastElementChild?.matches('svg.icon')).toBe(true);
    });

    it('say where results appear while there are none, without a footer rule', async () => {
        const empty = el('results-empty');
        const footer = el('results').closest('.haul')!.querySelector('.footer')!;
        el<HTMLInputElement>('output-dir').value = '/covers';
        el<HTMLTextAreaElement>('items').value = 'Dune';
        vi.mocked(Start).mockResolvedValueOnce([]);
        el('start').click();
        await vi.waitFor(() => expect(el('cancel').hidden).toBe(false));
        expect(empty.hidden).toBe(false);
        expect(empty.textContent).toBe('Results appear here.');
        expect(footer.classList.contains('ruled')).toBe(false);
        handler('job:done')({ok: 0, failed: 0, cancelled: 0});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
        await useLanguage('es');
        expect(empty.textContent).toBe(es['download.resultsEmpty']);
        await useLanguage('en');

        await startJob();
        expect(empty.hidden).toBe(true);
        expect(footer.classList.contains('ruled')).toBe(true);
        handler('job:done')({ok: 0, failed: 0, cancelled: 4});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
    });
});

describe('try an example', () => {
    afterEach(async () => {
        clearToasts();
        await useLanguage('en');
        el<HTMLTextAreaElement>('items').value = '';
        el('items').dispatchEvent(new Event('input'));
        selectType('books');
    });

    const items = () => el<HTMLTextAreaElement>('items');

    it('sits in the list toolbar after Import CSV as a dashed button, with a tooltip', async () => {
        selectType('books');
        const button = el<HTMLButtonElement>('try-example');
        expect(button.closest('.step-head .toolbar')).not.toBeNull();
        expect(el('import').nextElementSibling).toBe(button);
        expect(button.classList.contains('dashed')).toBe(true);
        expect(button.textContent).toBe('Try an example');
        expect(button.title).toBe('Fills in 3 sample books so you can see how it works');
        selectType('tv');
        expect(button.title).toBe('Fills in 1 sample TV series so you can see how it works');
        await useLanguage('es');
        selectType('books');
        expect(button.textContent).toBe(es['download.tryExample']);
        expect(button.title).toBe(es['download.tryExampleTitle_other'].replace('{n}', '3').replace('{noun}', 'libros'));
    });

    it('fills an empty list with the samples from Go, without a toast', () => {
        selectType('books');
        el('try-example').click();
        expect(items().value).toBe('Dune, Frank Herbert\nGuns, Germs, and Steel, Jared Diamond\nThe Hobbit, J.R.R. Tolkien\n');
        expect(el('count').textContent).toBe('3 items');
        expect(el('start').textContent).toBe('Download 3 covers');
        expect(document.querySelector('.toast')).toBeNull();
    });

    it('replaces a written list, offering to undo it', () => {
        selectType('nature');
        items().value = 'Fern\nMoss';
        el('items').dispatchEvent(new Event('input'));
        el('try-example').click();
        expect(items().value).toBe('Robin\nOak\n');
        const toast = document.querySelector('.toast');
        expect(toast?.className).toBe('toast toast-info');
        expect(toast?.querySelector('.toast-message')?.textContent).toBe('Example added');
        const undo = toast?.querySelector<HTMLButtonElement>('.toast-action');
        expect(undo?.textContent).toBe('Undo');
        undo?.click();
        expect(items().value).toBe('Fern\nMoss');
        expect(el('count').textContent).toBe('2 items');
    });

    it('does not undo over a list changed since', () => {
        selectType('nature');
        items().value = 'Fern';
        el('try-example').click();
        items().value = 'Robin\nOak\nIvy\n';
        document.querySelector<HTMLButtonElement>('.toast-action')?.click();
        expect(items().value).toBe('Robin\nOak\nIvy\n');
    });

    it('is hidden for a type without samples', () => {
        selectType('unlabelled');
        expect(el('try-example').hidden).toBe(true);
        selectType('manga');
        expect(el('try-example').hidden).toBe(false);
    });

    it('gives the placeholder its first sample', () => {
        selectType('manga');
        expect(items().placeholder).toContain('Berserk, 1989');
        expect(items().placeholder).not.toContain('Vagabond');
        selectType('unlabelled');
        expect(items().placeholder).toBe('Name\nOne per line');
    });

    it('is disabled while a download runs', async () => {
        selectType('books');
        items().value = 'Dune';
        vi.mocked(Start).mockResolvedValueOnce([]);
        el('start').click();
        await vi.waitFor(() => expect(el('cancel').hidden).toBe(false));
        expect(el<HTMLButtonElement>('try-example').disabled).toBe(true);
        handler('job:done')({ok: 0, failed: 0, cancelled: 0});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
        expect(el<HTMLButtonElement>('try-example').disabled).toBe(false);
    });

    it('keeps the sample CSV file as a small link with a tooltip', async () => {
        selectType('books');
        const link = el<HTMLButtonElement>('sample-csv');
        expect(link.classList.contains('link-button')).toBe(true);
        expect(link.textContent).toBe('Sample CSV file');
        expect(link.title).toBe('Saves a sample CSV file of books to edit in a spreadsheet, then bring it back with Import CSV');
        await useLanguage('es');
        expect(link.textContent).toBe(es['sample.link']);
        expect(link.title).toBe(es['sample.linkTitle'].replace('{media}', 'libros'));
    });
});

describe('quick tour', () => {
    afterEach(async () => {
        if (el<HTMLDialogElement>('tour').open) el('tour-skip').click();
        el('tab-download').click();
        if (!el('cancel').hidden) {
            handler('job:done')({ok: 0, failed: 0, cancelled: 1});
            await vi.waitFor(() => expect(el('start').hidden).toBe(false));
        }
        clearToasts();
        el<HTMLTextAreaElement>('items').value = '';
    });

    function press(key: string, init: KeyboardEventInit = {}) {
        const event = new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true, ...init});
        (document.activeElement ?? document.body).dispatchEvent(event);
        return event;
    }

    it('opens from the header button on the Download tab, and was seen already', () => {
        el('tab-print').click();
        el('tour-open').click();
        expect(el<HTMLDialogElement>('tour').open).toBe(true);
        expect(el('app').dataset.tab).toBe('download');
        expect(el('tour-step').textContent).toBe('Step 1 of 7');
        el('tour-skip').click();
        expect(document.activeElement).toBe(el('tour-open'));
        // Seen at startup: nothing to remember.
        expect(MarkTourSeen).not.toHaveBeenCalled();
    });

    it('keeps Ctrl+Enter from starting a download while it is open', () => {
        el<HTMLInputElement>('output-dir').value = '/covers';
        el<HTMLTextAreaElement>('items').value = 'Dune, Frank Herbert';
        el('tour-open').click();
        press('Enter', {ctrlKey: true});
        expect(Start).not.toHaveBeenCalled();
    });

    it('takes Esc to end itself, leaving a running download alone', async () => {
        el<HTMLInputElement>('output-dir').value = '/covers';
        el<HTMLTextAreaElement>('items').value = 'Dune, Frank Herbert';
        vi.mocked(Start).mockResolvedValueOnce([new main.ItemView({index: 0, title: 'Dune', creator: 'Frank Herbert'})]);
        el('start').click();
        await vi.waitFor(() => expect(el('cancel').hidden).toBe(false));
        vi.mocked(Cancel).mockClear();
        el('tour-open').click();
        press('Escape');
        expect(el<HTMLDialogElement>('tour').open).toBe(false);
        expect(Cancel).not.toHaveBeenCalled();
    });

    it('keeps Ctrl+P from saving a PDF while it is open', () => {
        el('tour-open').click();
        // Even with Print covers showing under it and Save PDF enabled.
        el('tab-print').click();
        const save = el<HTMLButtonElement>('export-pdf');
        const wasDisabled = save.disabled;
        save.disabled = false;
        const click = vi.fn((e: Event) => e.stopImmediatePropagation());
        save.addEventListener('click', click, {capture: true});
        expect(press('p', {ctrlKey: true}).defaultPrevented).toBe(true);
        expect(click).not.toHaveBeenCalled();
        save.removeEventListener('click', click, {capture: true});
        save.disabled = wasDisabled;
        expect(ExportPDF).not.toHaveBeenCalled();
    });
});

describe('stop', () => {
    afterEach(async () => {
        clearToasts();
        await useLanguage('en');
        el('tab-download').click();
        if (!el('cancel').hidden) {
            handler('job:done')({ok: 0, failed: 0, cancelled: 1});
            await vi.waitFor(() => expect(el('start').hidden).toBe(false));
        }
        clearToasts();
    });

    async function startRunning() {
        el<HTMLInputElement>('output-dir').value = '/covers';
        el<HTMLTextAreaElement>('items').value = 'Dune, Frank Herbert';
        vi.mocked(Start).mockResolvedValueOnce([new main.ItemView({index: 0, title: 'Dune', creator: 'Frank Herbert'})]);
        el('start').click();
        await vi.waitFor(() => expect(el('cancel').hidden).toBe(false));
        vi.mocked(Cancel).mockClear();
    }

    function escape(target: EventTarget = document.body) {
        const key = new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true});
        target.dispatchEvent(key);
        return key;
    }

    it('starts the results footer as a quiet Stop button with its Esc shortcut', async () => {
        const footer = el('results').closest('.haul')?.querySelector('.footer');
        expect(footer?.firstElementChild).toBe(el('cancel'));
        expect(el('cancel').classList.contains('ghost')).toBe(true);
        expect(el('cancel').textContent).toBe('Stop');
        expect(el('cancel').title).toBe('Stops after the current cover. Saved ones stay.');
        expect(el('cancel').dataset.shortcut).toBe('Esc');
        await useLanguage('es');
        expect(el('cancel').textContent).toBe(es['download.stop']);
        expect(el('cancel').title).toBe(es['download.stopTitle']);
    });

    it('stops a running download with Esc', async () => {
        await startRunning();
        const key = escape();
        expect(Cancel).toHaveBeenCalledTimes(1);
        expect(key.defaultPrevented).toBe(true);
        expect(el<HTMLButtonElement>('cancel').disabled).toBe(true);
    });

    it('does nothing with Esc while no download runs', () => {
        vi.mocked(Cancel).mockClear();
        const key = escape();
        expect(Cancel).not.toHaveBeenCalled();
        expect(key.defaultPrevented).toBe(false);
    });

    it('does not stop with Esc on another tab', async () => {
        await startRunning();
        el('tab-print').click();
        escape();
        el('tab-pages').click();
        escape();
        expect(Cancel).not.toHaveBeenCalled();
    });

    it('does not stop with Esc while a dialog is open: Esc closes the dialog', async () => {
        await startRunning();
        el('settings-open').click();
        const dialog = el<HTMLDialogElement>('settings-dialog');
        await vi.waitFor(() => expect(dialog.open).toBe(true));
        escape(dialog);
        expect(Cancel).not.toHaveBeenCalled();
        dialog.close();
    });

    it('does not stop with Esc while the lettering font picker is open', async () => {
        await startRunning();
        const picker = document.querySelector<HTMLElement>('.font-picker-button');
        expect(picker).not.toBeNull();
        picker?.setAttribute('aria-expanded', 'true');
        escape();
        picker?.setAttribute('aria-expanded', 'false');
        expect(Cancel).not.toHaveBeenCalled();
    });

    it('does not stop with Esc from inside a toast, which it closes instead', async () => {
        await startRunning();
        const toast = showToast({message: 'Saved', timeoutMs: 0});
        const close = toast.element.querySelector<HTMLButtonElement>('.toast-close')!;
        close.focus();
        escape(close);
        expect(toast.element.isConnected).toBe(false);
        expect(Cancel).not.toHaveBeenCalled();
    });
});

describe('print covers', () => {
    afterEach(() => {
        el('tab-download').click();
    });

    function ctrlP(): KeyboardEvent {
        const key = new KeyboardEvent('keydown', {key: 'p', ctrlKey: true, bubbles: true, cancelable: true});
        document.body.dispatchEvent(key);
        return key;
    }

    it('save the PDF with Ctrl+P on Print covers only', () => {
        const button = el<HTMLButtonElement>('export-pdf');
        const click = vi.fn();
        button.addEventListener('click', click);
        try {
            vi.mocked(ListCovers).mockResolvedValueOnce([]);
            el('tab-print').click();
            button.disabled = false;
            expect(ctrlP().defaultPrevented).toBe(true);
            expect(click).toHaveBeenCalledTimes(1);
            el('tab-download').click();
            expect(ctrlP().defaultPrevented).toBe(false);
            expect(click).toHaveBeenCalledTimes(1);
        } finally {
            button.removeEventListener('click', click);
            button.disabled = true;
        }
    });

    it('go to Download from the empty gallery', async () => {
        vi.mocked(ListCovers).mockResolvedValueOnce([]);
        el('tab-print').click();
        await vi.waitFor(() => expect(el('gallery-empty').hidden).toBe(false));
        el('go-download').click();
        expect(el('tab-download').getAttribute('aria-selected')).toBe('true');
        expect(el('panel-download').hidden).toBe(false);
    });

    it('draw the folder buttons as icon buttons with tooltips', async () => {
        for (const [id, key] of [['print-browse', 'print.browseTip'], ['print-refresh', 'print.refreshTip']] as const) {
            expect(el(id).querySelector('svg.icon'), id).not.toBeNull();
            expect(el(id).title, id).toBe(en[key]);
            expect(el(id).getAttribute('aria-label'), id).toBe(en[key]);
        }
        expect(el('export-pdf').querySelector('svg.icon')).not.toBeNull();
        expect(el('export-pdf').title).toBe(en['print.savePdfTitle']);
        await useLanguage('es');
        expect(el('print-browse').title).toBe(es['print.browseTip']);
        expect(el('export-pdf').textContent).toBe(es['print.savePdf']);
        expect(el('go-download').textContent).toBe(es['print.goToDownload']);
        expect(el('print-hint').textContent).toBe(es['print.galleryHint']);
        await useLanguage('en');
    });
});

describe('try again', () => {
    afterEach(async () => {
        await useLanguage('en');
        el('banner-close').click();
        vi.mocked(RetryItem).mockReset();
        await resetFolders();
    });

    const views = ['Dune', 'Circe', 'Emma', 'Robin', 'Blank', 'Nothing'].map((title, index) =>
        new main.ItemView({index, title, creator: index === 1 ? 'Madeline Miller' : ''}));

    function item(index: number, status: string, extra: Record<string, string> = {}) {
        const v = views[index];
        return {index, title: v.title, creator: v.creator, status, path: '', source: '', matched: '', code: '', error: '', ...extra};
    }

    const row = (index: number) => el('results').children[index] as HTMLLIElement;
    const retry = (index: number) => row(index).querySelector<HTMLButtonElement>('button.retry');
    const sticker = (index: number) => row(index).querySelector<HTMLElement>('.sticker')!;

    // finishedJob runs a job whose rows end ok, no match, failed with
    // Go's error only, stopped, empty title and no sources.
    async function finishedJob() {
        selectType('books');
        el<HTMLInputElement>('output-dir').value = '/covers';
        el<HTMLInputElement>('country').value = 'gb';
        el<HTMLTextAreaElement>('items').value = 'Dune\nCirce, Madeline Miller\nEmma\nRobin\nBlank\nNothing';
        vi.mocked(Start).mockResolvedValueOnce(views);
        el('start').click();
        await vi.waitFor(() => expect(el('results').children.length).toBe(6));
        handler('job:item')(item(0, 'ok', {path: '/covers/Dune.jpg', source: 'Apple Books'}));
        handler('job:item')(item(1, 'failed', {code: 'not_found', error: 'no match'}));
        handler('job:item')(item(2, 'failed', {error: 'HTTP 500'}));
        handler('job:item')(item(3, 'cancelled', {code: 'cancelled'}));
        handler('job:item')(item(4, 'failed', {code: 'empty_title'}));
        handler('job:item')(item(5, 'failed', {code: 'no_providers'}));
        expect(retry(1)?.disabled).toBe(true);
        handler('job:done')({ok: 1, failed: 4, cancelled: 1});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
        el<HTMLInputElement>('country').value = 'es';
    }

    it('replaces the sticker of a row that found nothing or failed, with a tooltip', async () => {
        await finishedJob();
        expect([0, 1, 2, 3, 4, 5].map((i) => retry(i) !== null)).toEqual([false, true, true, false, false, false]);
        expect(retry(1)?.textContent).toBe('Try again');
        expect(retry(1)?.type).toBe('button');
        expect(retry(1)?.title).toBe('Searches every source again for just this one');
        expect(retry(1)?.disabled).toBe(false);
        expect(sticker(1).hidden).toBe(true);
        expect(sticker(0).hidden).toBe(false);
        expect(sticker(1).getAttribute('aria-label')).toBe('failed');
        await useLanguage('es');
        expect(retry(1)?.textContent).toBe(es['download.tryAgain']);
        expect(retry(1)?.title).toBe(es['download.tryAgainTitle']);
    });

    it('searches again for that item, the row waiting meanwhile, and counts a saved cover', async () => {
        await finishedJob();
        retry(1)?.click();
        expect(RetryItem).toHaveBeenCalledWith(new main.RetryRequest({
            mediaType: 'books', title: 'Circe', creator: 'Madeline Miller', outputDir: '/covers', country: 'gb', index: 1,
        }));
        expect(row(1).className).toBe('result pending');
        expect(sticker(1).hidden).toBe(false);
        expect(sticker(1).textContent).toBe('Searching...');
        expect(retry(1)).toBeNull();
        expect(row(1).querySelector('.result-thumb')?.className).toBe('result-thumb');
        // One search at a time, and no batch meanwhile.
        expect(retry(2)?.disabled).toBe(true);
        expect(el<HTMLButtonElement>('start').disabled).toBe(true);

        handler('job:item')(item(1, 'ok', {path: '/covers/Circe.jpg', source: 'Open Library', thumbUrl: '/thumbs?path=c'}));
        expect(row(1).className).toBe('result ok');
        expect(sticker(1).textContent).toBe('Saved');
        expect(row(1).querySelector('.result-thumb img')?.getAttribute('src')).toBe('/thumbs?path=c');
        expect(el('summary').textContent).toBe('2 downloaded, 3 failed, 1 cancelled');
        expect(el('progress-text').textContent).toBe('6 of 6 done');
        handler('job:retry-done')({index: 1, status: 'ok'});
        expect(retry(2)?.disabled).toBe(false);
        expect(el<HTMLButtonElement>('start').disabled).toBe(false);
    });

    it('shows the button again when the item still finds nothing', async () => {
        await finishedJob();
        retry(2)?.click();
        handler('job:item')(item(2, 'failed', {code: 'not_found'}));
        handler('job:retry-done')({index: 2, status: 'failed'});
        expect(retry(2)?.disabled).toBe(false);
        expect(row(2).querySelector('.result-detail')?.textContent).toBe('No match yet. Check the spelling.');
        expect(el('summary').textContent).toBe('1 downloaded, 4 failed, 1 cancelled');
    });

    it('puts the row back and shows why when the search cannot start', async () => {
        await finishedJob();
        vi.mocked(RetryItem).mockRejectedValueOnce(new Error('a download is already running'));
        retry(1)?.click();
        await vi.waitFor(() => expect(el('banner').hidden).toBe(false));
        expect(el('banner-text').textContent).toBe('a download is already running');
        expect(row(1).className).toBe('result failed');
        expect(retry(1)?.disabled).toBe(false);
        expect(el<HTMLButtonElement>('start').disabled).toBe(false);
    });

    it('puts the row back when the search ends without a result', async () => {
        await finishedJob();
        retry(1)?.click();
        handler('job:retry-done')({index: 1, status: '', error: 'create output directory: denied'});
        expect(el('banner-text').textContent).toBe('create output directory: denied');
        expect(row(1).className).toBe('result failed');
        expect(sticker(1).hidden).toBe(true);
        expect(retry(1)?.disabled).toBe(false);
        expect(el('summary').textContent).toBe('1 downloaded, 4 failed, 1 cancelled');
    });

    it('stops with Esc', async () => {
        await finishedJob();
        retry(1)?.click();
        vi.mocked(Cancel).mockClear();
        document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        expect(Cancel).toHaveBeenCalledTimes(1);
        handler('job:item')(item(1, 'cancelled', {code: 'cancelled'}));
        handler('job:retry-done')({index: 1, status: 'cancelled'});
        // A stopped search leaves the row as it was: failed, with Try again.
        expect(row(1).className).toBe('result failed');
        expect(sticker(1).hidden).toBe(true);
        expect(retry(1)?.disabled).toBe(false);
        expect(row(1).querySelector('.result-detail')?.textContent).toBe('No match yet. Check the spelling.');
        expect(el('summary').textContent).toBe('1 downloaded, 4 failed, 1 cancelled');
        // And it can be tried again, still counted as failed.
        retry(1)?.click();
        handler('job:item')(item(1, 'ok', {path: '/covers/Circe.jpg', source: 'Open Library'}));
        handler('job:retry-done')({index: 1, status: 'ok'});
        expect(el('summary').textContent).toBe('2 downloaded, 3 failed, 1 cancelled');
    });

    it('keeps the earlier rows on their own job when a new download cannot start', async () => {
        await finishedJob();
        selectType('manga');
        el<HTMLInputElement>('output-dir').value = '/elsewhere';
        el<HTMLTextAreaElement>('items').value = 'Berserk, 1989';
        vi.mocked(Start).mockRejectedValueOnce(new Error('cannot start'));
        el('start').click();
        await vi.waitFor(() => expect(el('banner-text').textContent).toBe('cannot start'));
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
        expect(el('summary').textContent).toBe('1 downloaded, 4 failed, 1 cancelled');
        expect(el('open-folder').hidden).toBe(false);
        retry(1)?.click();
        expect(RetryItem).toHaveBeenCalledWith(new main.RetryRequest({
            mediaType: 'books', title: 'Circe', creator: 'Madeline Miller', outputDir: '/covers', country: 'gb', index: 1,
        }));
        handler('job:item')(item(1, 'ok', {path: '/covers/Circe.jpg', source: 'Open Library'}));
        handler('job:retry-done')({index: 1, status: 'ok'});
        expect(el('summary').textContent).toBe('2 downloaded, 3 failed, 1 cancelled');
        selectType('books');
    });
});

describe('csv drop', () => {
    afterEach(async () => {
        await useLanguage('en');
        el('banner-close').click();
        el('tab-download').click();
        vi.mocked(ImportCSVPath).mockReset();
        el<HTMLTextAreaElement>('items').value = '';
        el('items').dispatchEvent(new Event('input'));
    });

    const overlay = () => el('items').closest('.lined-list')?.querySelector<HTMLElement>('.drop-overlay');

    it('listens for files dropped on a drop target', () => {
        expect(typeof dropFiles).toBe('function');
        expect(dropUsesTarget).toBe(true);
    });

    it('says where to drop on the list while a file is dragged over it', async () => {
        expect(overlay()?.getAttribute('aria-hidden')).toBe('true');
        expect(overlay()?.textContent).toBe('Drop your .csv file here');
        await useLanguage('es');
        expect(overlay()?.textContent).toBe(es['download.dropHere']);
    });

    it('mentions dropping in the Import CSV tooltip', async () => {
        expect(el('import').title).toBe('Replaces the list with the rows of a .csv file. You can also drop a file on the list.');
        await useLanguage('es');
        expect(el('import').title).toBe(es['download.importTitle']);
    });

    it('imports a dropped .csv file like Import CSV', async () => {
        el<HTMLTextAreaElement>('items').value = 'Old';
        vi.mocked(ImportCSVPath).mockResolvedValueOnce('Dune, Frank Herbert\nEmma, Jane Austen\n');
        dropFiles(10, 20, ['/home/me/Books.CSV']);
        await vi.waitFor(() => expect(el<HTMLTextAreaElement>('items').value).toBe('Dune, Frank Herbert\nEmma, Jane Austen\n'));
        expect(ImportCSVPath).toHaveBeenCalledWith('/home/me/Books.CSV');
        expect(el('count').textContent).toBe('2 items');
    });

    it('takes the first .csv of several files', async () => {
        vi.mocked(ImportCSVPath).mockResolvedValueOnce('Dune\n');
        dropFiles(0, 0, ['/a/photo.png', '/a/books.csv', '/a/more.csv']);
        await vi.waitFor(() => expect(el<HTMLTextAreaElement>('items').value).toBe('Dune\n'));
        expect(ImportCSVPath).toHaveBeenCalledTimes(1);
        expect(ImportCSVPath).toHaveBeenCalledWith('/a/books.csv');
    });

    it('explains when no .csv file was dropped', async () => {
        el<HTMLTextAreaElement>('items').value = 'Old';
        dropFiles(0, 0, ['/a/photo.png', '/a/notes.txt']);
        expect(ImportCSVPath).not.toHaveBeenCalled();
        expect(el('banner').hidden).toBe(false);
        expect(el('banner-text').textContent).toBe('Only .csv files can be dropped here. Save your list as CSV and try again.');
        expect(el<HTMLTextAreaElement>('items').value).toBe('Old');
        await useLanguage('es');
        dropFiles(0, 0, ['/a/photo.png']);
        expect(el('banner-text').textContent).toBe(es['download.errDropNotCSV']);
    });

    it('shows an import error in the banner', async () => {
        vi.mocked(ImportCSVPath).mockRejectedValueOnce(new Error('empty.csv: no items found'));
        dropFiles(0, 0, ['/a/empty.csv']);
        await vi.waitFor(() => expect(el('banner-text').textContent).toBe('Could not import CSV: empty.csv: no items found'));
    });

    it('ignores drops on other tabs', () => {
        el('tab-print').click();
        dropFiles(0, 0, ['/a/books.csv']);
        el('tab-pages').click();
        dropFiles(0, 0, ['/a/books.csv']);
        expect(ImportCSVPath).not.toHaveBeenCalled();
        expect(el('banner').hidden).toBe(true);
    });

    it('ignores drops while a download runs', async () => {
        el<HTMLInputElement>('output-dir').value = '/covers';
        el<HTMLTextAreaElement>('items').value = 'Dune';
        vi.mocked(Start).mockResolvedValueOnce([]);
        el('start').click();
        await vi.waitFor(() => expect(el('cancel').hidden).toBe(false));
        dropFiles(0, 0, ['/a/books.csv']);
        expect(ImportCSVPath).not.toHaveBeenCalled();
        handler('job:done')({ok: 0, failed: 0, cancelled: 0});
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
        clearToasts();
    });
});

describe('done toast', () => {
    afterEach(async () => {
        clearToasts();
        await useLanguage('en');
        await resetFolders();
    });

    const toastTexts = () => Array.from(document.querySelectorAll('.toast'), (toast) => ({
        tone: toast.className,
        message: toast.querySelector('.toast-message')?.textContent,
        detail: toast.querySelector('.toast-detail')?.textContent ?? null,
        actions: Array.from(toast.querySelectorAll('.toast-action'), (b) => b.textContent),
    }));

    async function run(folder: string, done: Record<string, number>) {
        clearToasts();
        el<HTMLInputElement>('output-dir').value = folder;
        el<HTMLTextAreaElement>('items').value = 'Dune, Frank Herbert';
        vi.mocked(Start).mockResolvedValueOnce([new main.ItemView({index: 0, title: 'Dune', creator: 'Frank Herbert'})]);
        el('start').click();
        await vi.waitFor(() => expect(el('cancel').hidden).toBe(false));
        handler('job:done')(done);
        await vi.waitFor(() => expect(el('start').hidden).toBe(false));
    }

    it('say how many covers were saved and where, with Open folder', async () => {
        await run('/home/me/Books 2026/', {ok: 12, failed: 1, cancelled: 0});
        expect(toastTexts()).toEqual([{
            tone: 'toast toast-ok', message: '12 covers saved', detail: 'to Books 2026 · 1 had no match', actions: ['Open folder'],
        }]);
        // The summary stays.
        expect(el('summary').textContent).toBe('12 downloaded, 1 failed');
        vi.mocked(OpenFolder).mockClear();
        document.querySelector<HTMLButtonElement>('.toast-action')?.click();
        expect(OpenFolder).toHaveBeenCalledWith('/home/me/Books 2026/');
        expect(document.querySelector('.toast')).toBeNull();
    });

    it('pluralise, and leave out the parts that are zero', async () => {
        await run('/covers', {ok: 1, failed: 0, cancelled: 0});
        expect(toastTexts()).toEqual([{tone: 'toast toast-ok', message: '1 cover saved', detail: 'to covers', actions: ['Open folder']}]);
        await run('', {ok: 2, failed: 0, cancelled: 0});
        expect(toastTexts()[0].detail).toBeNull();
    });

    it('offer no Open folder when nothing was saved', async () => {
        await run('/covers', {ok: 0, failed: 2, cancelled: 0});
        expect(toastTexts()).toEqual([{tone: 'toast toast-info', message: '0 covers saved', detail: 'to covers · 2 had no match', actions: []}]);
    });

    it('say a stopped download stopped', async () => {
        await run('/covers', {ok: 3, failed: 1, cancelled: 4});
        expect(toastTexts()).toEqual([{
            tone: 'toast toast-info', message: 'Stopped: 3 covers saved', detail: 'to covers · 1 had no match · 4 not searched', actions: ['Open folder'],
        }]);
    });

    it('speak the current language', async () => {
        await useLanguage('es');
        await run('/covers', {ok: 1, failed: 2, cancelled: 1});
        expect(toastTexts()[0].message).toBe(es['toast.stopped_one'].replace('{n}', '1'));
        expect(toastTexts()[0].detail).toBe(`${es['toast.to'].replace('{folder}', 'covers')} · 2 ${es['toast.noMatch_other'].replace('{n} ', '')} · 1 ${es['toast.notSearched_one'].replace('{n} ', '')}`);
        expect(toastTexts()[0].actions).toEqual([es['download.openFolder']]);
    });

    it('do not show when the download could not run', async () => {
        await run('/covers', {ok: 0, failed: 0, cancelled: 0, error: 'boom'} as unknown as Record<string, number>);
        expect(document.querySelector('.toast')).toBeNull();
        expect(el('banner').hidden).toBe(false);
        el('banner-close').click();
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

// Last: these start the app again with the quick tour never seen.
describe('quick tour on startup', () => {
    let app: typeof import('../wailsjs/go/main/App');

    async function startAgain(first: boolean) {
        vi.resetModules();
        startView.value = undefined;
        tourSeen.value = false;
        app = await import('../wailsjs/go/main/App');
        vi.mocked(app.FirstRun).mockImplementation(async () => first);
        vi.mocked(app.MarkTourSeen).mockClear();
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
        await import('./main');
        await vi.waitFor(() => expect(app.FirstRun).toHaveBeenCalledTimes(1));
    }

    afterEach(() => {
        tourSeen.value = true;
        vi.mocked(app.FirstRun).mockImplementation(async () => false);
    });

    it('shows the tour once and remembers it when it ends', async () => {
        await startAgain(false);
        await vi.waitFor(() => expect(el<HTMLDialogElement>('tour').open).toBe(true));
        expect(el('tour-step').textContent).toBe('Step 1 of 7');
        expect(document.activeElement).toBe(el('tour-next'));
        expect(app.MarkTourSeen).not.toHaveBeenCalled();
        el('tour-skip').click();
        expect(app.MarkTourSeen).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(el('tour-open'));
        // Taken again from its button, it is not saved again.
        el('tour-open').click();
        el('tour-skip').click();
        expect(app.MarkTourSeen).toHaveBeenCalledTimes(1);
    });

    it('logs a failure to remember it, without showing an error', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await startAgain(false);
        vi.mocked(app.MarkTourSeen).mockRejectedValueOnce(new Error('disk full'));
        await vi.waitFor(() => expect(el<HTMLDialogElement>('tour').open).toBe(true));
        el('tour-skip').click();
        await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('disk full')));
        expect(el('banner').hidden).toBe(true);
        warn.mockRestore();
    });

    it('on the first run, shows the tour once Settings closes', async () => {
        await startAgain(true);
        await vi.waitFor(() => expect(el<HTMLDialogElement>('settings-dialog').open).toBe(true));
        expect(el<HTMLDialogElement>('tour').open).toBe(false);
        el('settings-close').click();
        el('settings-dialog').dispatchEvent(new Event('close'));
        await vi.waitFor(() => expect(el<HTMLDialogElement>('tour').open).toBe(true));
        el('tour-skip').click();
        expect(app.MarkTourSeen).toHaveBeenCalledTimes(1);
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
        expect(el('sample-csv').textContent).toBe('Sample CSV file');
        expect(el('try-example').hidden).toBe(true);
        expect(lookedUpByMistake(vi.mocked(i18n.has).mock.calls)).toEqual([]);
    });
});
