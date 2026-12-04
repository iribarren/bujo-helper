import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

import {afterEach, beforeAll, beforeEach, describe, expect, it, type Mock, vi} from 'vitest';

import {ChooseFolder, ExportPDF, ListCovers, OpenFile, PreviewPDF, PrintCropModes, PrintFormats, PrintPages, PrintPapers, PrintSizes, SavePrintPrefs} from '../wailsjs/go/main/App';
import {main, settings, sheet} from '../wailsjs/go/models';
import {en} from './i18n/en';
import {es} from './i18n/es';
import {useLanguage} from './language';
import {fontFamily} from './lettering';
import {activeCrop, initPrint, perPageOf, sizeDetail, sizePerPageOf, usesCutOf, usesSizeOf, type SelectionShape} from './print';
import {clearToasts} from './toast';
import {fakePdf, renders, resetFakePdfs} from './previewMock';
import type {View} from './view';

vi.mock('pdfjs-dist/legacy/build/pdf.mjs', async () => (await import('./previewMock')).pdfjsMock);
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({default: '/pdf.worker.min.mjs'}));

// The print formats as PrintFormats sends them (see internal/sheet.Formats),
// with every field set; for the option layout tests.
const {formatList, cropList, paperList, sizeList, cutList, coverList, fontList} = vi.hoisted(() => {
    const format = (id: string, flags: {usesSize?: boolean; usesCut?: boolean; usesCrop?: boolean; usesHeader?: boolean; usesLettering?: boolean}) => ({
        id,
        label: id,
        noun: 'cover',
        usesSize: false,
        usesCut: false,
        usesCrop: false,
        usesHeader: false,
        usesLettering: false,
        default: id === 'covers',
        ...flags,
    });
    return {
        formatList: [
            format('covers', {usesSize: true, usesCut: true, usesCrop: true}),
            format('cards', {usesLettering: true}),
            format('spines', {usesSize: true}),
            format('stubs', {}),
            format('fullpage', {usesHeader: true, usesLettering: true}),
            format('checklist', {usesHeader: true, usesLettering: true}),
            format('polaroid', {usesSize: true}),
        ],
        cropList: [{id: 'none', label: 'None', usesSize: true, usesCut: true, frames: 1, default: true}],
        // Papers, sizes, cut modes and covers for the paper tests; every
        // format fits 25 covers a page.
        paperList: [
            ['a4', 'A4', 210, 297, true],
            ['letter', 'US Letter', 215.9, 279.4, false],
            ['a5', 'A5', 148, 210, false],
            ['b5', 'B5', 176, 250, false],
        ].map(([id, label, width, height, isDefault]) => ({
            id, label, width, height, default: isDefault,
            perPage: Object.fromEntries(['covers', 'cards', 'spines', 'stubs', 'fullpage', 'checklist', 'polaroid']
                .map((f) => [f, {'': 25, standard: 25}])),
            headerPerPage: {fullpage: 20, checklist: 20},
            squarePerPage: {},
            cropPerPage: {},
        })),
        sizeList: [{id: 'standard', label: 'Standard', coverHeight: 70, default: true}],
        cutList: [
            {id: 'border', label: 'Border', default: true},
            {id: 'bleed', label: 'Bleed + crop marks', default: false},
            {id: 'none', label: 'None', default: false},
        ],
        coverList: [
            {path: '/covers/a.jpg', name: 'a.jpg', width: 400, height: 600, thumbUrl: 'a'},
            {path: '/covers/b.jpg', name: 'b.jpg', width: 400, height: 600, thumbUrl: 'b'},
        ],
        fontList: [
            ['go', 'Default', 'sans', 'stroke'],
            ['titan-one', 'Titan One', 'display', 'stroke'],
            ['bungee-outline', 'Bungee Outline', 'hollow', 'native'],
        ].map(([id, label, group, hollow]) => ({
            id, label, group, hollow, licence: 'OFL-1.1', url: `/fonts/${id}.ttf`, licenceUrl: `/fonts/${id}/licence`, default: id === 'go',
        })),
    };
});

vi.mock('../wailsjs/go/main/App', async (importOriginal) => {
    const original = await importOriginal<Record<string, unknown>>();
    const stubs: Record<string, unknown> = {};
    for (const name of Object.keys(original)) {
        stubs[name] = vi.fn(async () => undefined);
    }
    stubs.PrintPapers = vi.fn(async () => paperList);
    stubs.PrintSizes = vi.fn(async () => sizeList);
    stubs.PrintCutModes = vi.fn(async () => cutList);
    stubs.ListCovers = vi.fn(async () => coverList);
    stubs.PrintPages = vi.fn(async () => ({pages: 1, allSquare: false, widePerPage: null}));
    stubs.ExportPDF = vi.fn(async () => '/out/covers_A4.pdf');
    stubs.PreviewPDF = vi.fn(async () => ({url: '/preview?id=1', pages: 1}));
    stubs.PrintFormats = vi.fn(async () => formatList.map((f) => main.PrintFormatInfo.createFrom(f)));
    stubs.PrintCropModes = vi.fn(async () => cropList.map((c) => main.PrintCropModeInfo.createFrom(c)));
    stubs.LetteringFonts = vi.fn(async () => fontList);
    return stubs;
});

// A4 counts as PrintPapers sends them (see app_test.go).
const a4 = main.PrintPaperInfo.createFrom({
    id: 'a4',
    perPage: {covers: {mini: 81, standard: 25, large: 9}, spines: {mini: 144, standard: 80, large: 48}, cards: {'': 8}},
    headerPerPage: {},
    squarePerPage: {covers: {mini: 54, standard: 15, large: 6}},
    cropPerPage: {instax: {'': 9}, square: {mini: 54, standard: 15, large: 6}, strip3: {'': 9}, strip4: {'': 12}, wallet: {'': 6}},
});
const covers = main.PrintFormatInfo.createFrom({id: 'covers', usesSize: true, usesCut: true, usesCrop: true});
const spines = main.PrintFormatInfo.createFrom({id: 'spines', usesSize: true, usesCut: false, usesCrop: false});
const cards = main.PrintFormatInfo.createFrom({id: 'cards', usesSize: false, usesCut: false, usesCrop: false});

describe('sizePerPageOf', () => {
    const paintings: SelectionShape = {allSquare: false, widePerPage: {mini: 36, standard: 10, large: 3}};
    const cases: Array<[name: string, format: main.PrintFormatInfo, size: string, shape: SelectionShape | undefined, want: number | undefined]> = [
        ['2:3 count before PrintPages answers', covers, 'standard', undefined, 25],
        ['2:3 count for mixed shapes', covers, 'standard', {allSquare: false, widePerPage: null}, 25],
        ['square count when every image is square', covers, 'standard', {allSquare: true}, 15],
        ['wide count when every image gets a wide cell', covers, 'standard', paintings, 10],
        ['wide count at another size', covers, 'mini', paintings, 36],
        ['2:3 count at a size with no wide count', covers, 'large', {allSquare: false, widePerPage: {mini: 30}}, 9],
        ['spines ignore the shape', spines, 'standard', {allSquare: true}, 80],
        ['no count for a format without sizes', cards, '', paintings, undefined],
    ];
    for (const [name, format, size, shape, want] of cases) {
        it(name, () => {
            expect(sizePerPageOf(a4, format, size, shape)).toBe(want);
        });
    }

    it('is undefined until the papers load', () => {
        expect(sizePerPageOf(undefined, covers, 'standard', paintings)).toBeUndefined();
    });
});

// Crop modes as PrintCropModes sends them (see app_test.go).
const crop = (id: string, usesSize: boolean, usesCut: boolean, frames = 1) =>
    main.PrintCropModeInfo.createFrom({id, usesSize, usesCut, frames, default: id === 'none'});
const none = crop('none', true, true);
const instax = crop('instax', false, false);
const square = crop('square', true, true);
const strip4 = crop('strip4', false, false, 4);
const wallet = crop('wallet', false, true);

describe('activeCrop', () => {
    it('is the chosen mode on a cover sheet', () => {
        expect(activeCrop(covers, instax)).toBe(instax);
    });
    it('is undefined for None, a format without cropping, or before they load', () => {
        expect(activeCrop(covers, none)).toBeUndefined();
        expect(activeCrop(spines, instax)).toBeUndefined();
        expect(activeCrop(undefined, instax)).toBeUndefined();
        expect(activeCrop(covers, undefined)).toBeUndefined();
    });
});

describe('usesSizeOf and usesCutOf', () => {
    const cases: Array<[name: string, format: main.PrintFormatInfo | undefined, crop: main.PrintCropModeInfo | undefined, size: boolean, cut: boolean]> = [
        ['cover sheet, no crop', covers, none, true, true],
        ['instant mini', covers, instax, false, false],
        ['square', covers, square, true, true],
        ['photo strip', covers, strip4, false, false],
        ['wallet', covers, wallet, false, true],
        ['spines ignore the crop', spines, instax, true, false],
        ['cards', cards, wallet, false, false],
        ['before the formats load', undefined, undefined, true, true],
    ];
    for (const [name, format, c, size, cut] of cases) {
        it(name, () => {
            expect(usesSizeOf(format, c)).toBe(size);
            expect(usesCutOf(format, c)).toBe(cut);
        });
    }
});

describe('perPageOf with a crop mode', () => {
    const cases: Array<[name: string, format: main.PrintFormatInfo, c: main.PrintCropModeInfo | undefined, size: string, want: number | undefined]> = [
        ['no crop keeps the cover count', covers, none, 'standard', 25],
        ['instant minis', covers, instax, '', 9],
        ['squares follow the size', covers, square, 'large', 6],
        ['photos in strips', covers, strip4, '', 12],
        ['wallets', covers, wallet, '', 6],
        ['spines ignore the crop', spines, instax, 'standard', 80],
    ];
    for (const [name, format, c, size, want] of cases) {
        it(name, () => {
            expect(perPageOf(a4, format, size, false, c)).toBe(want);
        });
    }
});

describe('sizePerPageOf with a crop mode', () => {
    const paintings: SelectionShape = {allSquare: false, widePerPage: {mini: 36, standard: 10, large: 3}};
    it('labels square sizes with the square count, whatever the shape', () => {
        expect(sizePerPageOf(a4, covers, 'mini', paintings, square)).toBe(54);
        expect(sizePerPageOf(a4, covers, 'standard', {allSquare: true}, square)).toBe(15);
    });
    it('has no count for a crop mode without sizes', () => {
        expect(sizePerPageOf(a4, covers, 'standard', paintings, instax)).toBeUndefined();
    });
    it('keeps the shaped counts with no crop', () => {
        expect(sizePerPageOf(a4, covers, 'standard', paintings, none)).toBe(10);
    });
});

describe('Print covers tab', () => {
    // The saved printable style (Settings), as main.ts hands it over.
    let printStyle = '';
    let printTab: ReturnType<typeof initPrint>;

    function el<T extends HTMLElement>(id: string): T {
        const node = document.getElementById(id);
        if (!node) throw new Error(`missing #${id}`);
        return node as T;
    }

    beforeAll(async () => {
        resetFakePdfs();
        fakePdf('/preview?id=1', 1);
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
        const tab = initPrint({
            outputFolder: () => '/covers',
            showError: () => {},
            hideError: () => {},
            mediaTypes: () => [],
            mediaType: () => 'books',
            // No debounce: the preview tests cover it.
            previewDelay: 0,
            printStyle: () => printStyle,
        });
        printTab = tab;
        await vi.waitFor(() => expect(el<HTMLSelectElement>('print-format').options.length).toBe(formatList.length));
        tab.activate();
        await vi.waitFor(() => expect(el('gallery').children.length).toBe(coverList.length));
    });

    function chooseFormat(id: string) {
        const select = el<HTMLSelectElement>('print-format');
        select.value = id;
        select.dispatchEvent(new Event('change'));
    }

    // paperRadio is the Paper radio of id.
    function paperRadio(id: string): HTMLButtonElement {
        const node = el('print-paper').querySelector<HTMLButtonElement>(`[role="radio"][data-value="${id}"]`);
        if (!node) throw new Error(`missing paper ${id}`);
        return node;
    }

    // pickFont chooses the font id in the Lettering font picker.
    function pickFont(id: string) {
        el('print-font').click();
        const option = el('print-font-list').querySelector<HTMLElement>(`[role="option"][data-value="${id}"]`);
        if (!option) throw new Error(`missing font ${id}`);
        option.click();
    }

    function setColourIn(on: boolean) {
        const box = el<HTMLInputElement>('print-colour-in');
        if (box.checked !== on) box.click();
    }

    describe('option groups', () => {
        it('group the options in fieldsets with legends', () => {
            const legends = Array.from(el('print-options').querySelectorAll('fieldset > legend'), (l) => l.textContent);
            expect(legends).toEqual(['Covers from', 'What do you want to print?', 'Page', 'Lettering']);
            const groupOf = (id: string) => el(id).closest('fieldset')?.id;
            expect(groupOf('print-dir')).toBe('print-group-covers');
            expect(groupOf('print-format')).toBe('print-group-layout');
            expect(groupOf('print-size')).toBe('print-group-layout');
            expect(groupOf('print-crop')).toBe('print-group-layout');
            expect(groupOf('print-media')).toBe('print-group-layout');
            expect(groupOf('print-paper')).toBe('print-group-page');
            expect(groupOf('print-cut')).toBe('print-group-page');
            expect(groupOf('print-credits')).toBe('print-group-page');
            expect(groupOf('print-header')).toBe('print-group-lettering');
            expect(groupOf('print-lettering-hint')).toBe('print-group-lettering');
            expect(groupOf('print-font')).toBe('print-group-lettering');
            expect(groupOf('print-colour-in')).toBe('print-group-lettering');
        });

        // Lettering is always shown: the header for the formats that print
        // one, a muted hint for the others, and the font and Colour-in for
        // the formats that print lettering.
        const cases: Array<[format: string, header: boolean, lettering: boolean]> = [
            ['covers', false, false],
            ['cards', false, true],
            ['spines', false, false],
            ['stubs', false, false],
            ['fullpage', true, true],
            ['checklist', true, true],
            ['polaroid', false, false],
        ];
        for (const [format, header, lettering] of cases) {
            it(`${format}: Lettering with ${header ? 'the header' : 'a hint'}${lettering ? ', the font and Colour-in' : ''}`, () => {
                chooseFormat(format);
                expect(el('print-group-covers').hidden).toBe(false);
                expect(el('print-group-layout').hidden).toBe(false);
                expect(el('print-group-page').hidden).toBe(false);
                expect(el('print-group-lettering').hidden).toBe(false);
                expect(el('print-header-field').hidden).toBe(!header);
                expect(el('print-lettering-hint').hidden).toBe(header);
                if (!header) expect(el('print-lettering-hint').textContent).toBe('This format prints no header.');
                expect(el('print-font-field').hidden).toBe(!lettering);
                expect(el('print-colour-in-field').hidden).toBe(!lettering);
            });
        }

        it('hide a group when none of its fields is shown', () => {
            // Paper and Credits page are always shown; hidden here, the Page
            // group follows the cut mode, which review cards do not use.
            const paper = el('print-paper').closest<HTMLElement>('.field')!;
            const credits = el('print-credits').closest<HTMLElement>('.field')!;
            paper.hidden = true;
            credits.hidden = true;
            try {
                chooseFormat('cards');
                expect(el('print-group-page').hidden).toBe(true);
                chooseFormat('covers');
                expect(el('print-group-page').hidden).toBe(false);
            } finally {
                paper.hidden = false;
                credits.hidden = false;
            }
        });
    });

    describe('hint info dots', () => {
        it('sit beside the Paper and Cut captions, carrying their hints', () => {
            for (const id of ['print-paper', 'print-cut']) {
                const control = el(id);
                const caption = document.getElementById(control.getAttribute('aria-labelledby') ?? '');
                const dot = caption?.nextElementSibling;
                expect(dot?.classList.contains('info-dot'), id).toBe(true);
                expect((dot as HTMLElement).title, id).toBe(control.title);
            }
            expect(el<HTMLLabelElement>('print-cut-field').htmlFor).toBe('print-cut');
        });
    });

    describe('paper', () => {
        it('is a segmented group of the Go papers, the default checked', () => {
            const group = el('print-paper');
            expect(group.getAttribute('role')).toBe('radiogroup');
            expect(group.classList.contains('segmented')).toBe(true);
            expect(Array.from(group.querySelectorAll('[role="radio"]'), (r) => r.textContent)).toEqual(['A4', 'US Letter', 'A5', 'B5']);
            expect(paperRadio('a4').getAttribute('aria-checked')).toBe('true');
            expect(paperRadio('b5').title).toBe('B5 · 176 × 250 mm');
        });

        it('drives PrintPages and ExportPDF with the same options', async () => {
            chooseFormat('covers');
            el('select-all').click();
            paperRadio('a5').click();
            const want = {
                format: 'covers',
                size: 'standard',
                paper: 'a5',
                crop: '',
                cut: 'border',
                dateLabel: '',
                header: '',
                font: '',
                colourIn: false,
                credits: true,
            };
            await vi.waitFor(() => {
                const calls = vi.mocked(PrintPages).mock.calls;
                expect({...calls[calls.length - 1][1]}).toEqual(want);
            });
            el('export-pdf').click();
            await vi.waitFor(() => expect(ExportPDF).toHaveBeenCalled());
            const [paths, dir, opts] = vi.mocked(ExportPDF).mock.calls[0];
            expect(paths).toEqual(['/covers/a.jpg', '/covers/b.jpg']);
            expect(dir).toBe('/covers');
            expect({...opts}).toEqual(want);
            paperRadio('a4').click();
        });
    });

    describe('lettering', () => {
        function lastPrintPages(): Record<string, unknown> {
            const calls = vi.mocked(PrintPages).mock.calls;
            return {...calls[calls.length - 1][1]};
        }

        afterEach(() => {
            pickFont('go');
            setColourIn(false);
            chooseFormat('covers');
        });

        it('lists the fonts from LetteringFonts, the default chosen', async () => {
            await vi.waitFor(() => expect(el('print-font-list').querySelectorAll('[role="option"]').length).toBe(fontList.length));
            expect(el('print-font').querySelector('.font-picker-name')?.textContent).toBe('Default');
            expect(document.head.querySelectorAll('style#lettering-font-faces').length).toBe(1);
        });

        for (const format of ['fullpage', 'cards']) {
            it(`${format}: sends the chosen font and Colour-in to PrintPages and ExportPDF`, async () => {
                chooseFormat(format);
                el('select-all').click();
                pickFont('titan-one');
                setColourIn(true);
                // Colour-in never changes the page count, so PrintPages may
                // not be asked again for it.
                await vi.waitFor(() => expect(lastPrintPages()).toEqual(expect.objectContaining({format, font: 'titan-one'})));
                el('export-pdf').click();
                await vi.waitFor(() => {
                    const calls = vi.mocked(ExportPDF).mock.calls;
                    expect({...calls[calls.length - 1][2]}).toEqual(expect.objectContaining({format, font: 'titan-one', colourIn: true}));
                });
            });
        }

        it('sends the stored Colour-in with a hollow font', async () => {
            chooseFormat('fullpage');
            el('select-all').click();
            pickFont('bungee-outline');
            expect(el<HTMLInputElement>('print-colour-in').checked).toBe(true);
            await vi.waitFor(() => expect(lastPrintPages()).toEqual(expect.objectContaining({font: 'bungee-outline', colourIn: false})));
        });

        it('sends no font and no Colour-in for a format without lettering', async () => {
            chooseFormat('fullpage');
            el('select-all').click();
            pickFont('titan-one');
            setColourIn(true);
            chooseFormat('spines');
            await vi.waitFor(() => expect(lastPrintPages()).toEqual(expect.objectContaining({format: 'spines', font: '', colourIn: false})));
        });
    });

    describe('Gallery | Preview', () => {
        // viewRadio is the switch's radio of view.
        function viewRadio(view: string): HTMLButtonElement {
            const node = el('print-view').querySelector<HTMLButtonElement>(`[role="radio"][data-value="${view}"]`);
            if (!node) throw new Error(`missing view ${view}`);
            return node;
        }

        function view(): string {
            return el('print-view').querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.dataset.value ?? '';
        }

        function lastPreviewPDF(): [string[], Record<string, unknown>] {
            const calls = vi.mocked(PreviewPDF).mock.calls;
            expect(calls.length).toBeGreaterThan(0);
            const [paths, opts] = calls[calls.length - 1];
            return [paths, {...opts}];
        }

        function cardCheck(i: number): HTMLInputElement {
            return el('gallery').querySelectorAll<HTMLInputElement>('input.card-check')[i];
        }

        // pause lets pending timers and promises run.
        const pause = () => new Promise((done) => setTimeout(done, 20));

        afterEach(() => {
            viewRadio('gallery').click();
            el('select-all').click();
            paperRadio('a4').click();
        });

        it('is a segmented switch in the toolbar, on Gallery at first', () => {
            const group = el('print-view');
            expect(group.getAttribute('role')).toBe('radiogroup');
            expect(group.classList.contains('segmented')).toBe(true);
            expect(group.closest('.toolbar')).not.toBeNull();
            expect(group.getAttribute('aria-label')).toBe('View');
            expect(Array.from(group.querySelectorAll('[role="radio"]'), (r) => r.textContent)).toEqual(['Pick covers', 'Preview']);
            expect(view()).toBe('gallery');
            expect(el('gallery').hidden).toBe(false);
            expect(el('print-preview').hidden).toBe(true);
            expect(el('print-pager').hidden).toBe(true);
        });

        it('renders nothing while the gallery is shown', async () => {
            el('select-all').click();
            paperRadio('a5').click();
            cardCheck(0).click();
            await pause();
            expect(PreviewPDF).not.toHaveBeenCalled();
        });

        it('shows the PDF of the selected covers with the current options', async () => {
            el('select-all').click();
            paperRadio('b5').click();
            viewRadio('preview').click();
            expect(el('gallery').hidden).toBe(true);
            expect(el('gallery-empty').hidden).toBe(true);
            expect(el('print-preview').hidden).toBe(false);
            expect(el('print-pager').hidden).toBe(false);
            await vi.waitFor(() => expect(PreviewPDF).toHaveBeenCalledTimes(1));
            const [paths, opts] = lastPreviewPDF();
            expect(paths).toEqual(['/covers/a.jpg', '/covers/b.jpg']);
            expect(opts).toEqual(expect.objectContaining({format: 'covers', paper: 'b5', cut: 'border'}));
            await vi.waitFor(() => expect(el('print-sheet').querySelector('canvas')).not.toBeNull());
            expect(el('print-preview-count').textContent).toBe('Page 1 of 1');
            expect(renders.at(-1)).toEqual({url: '/preview?id=1', page: 1});
        });

        it('renders again when the selection or an option changes', async () => {
            viewRadio('preview').click();
            cardCheck(0).click();
            await vi.waitFor(() => expect(lastPreviewPDF()[0]).toEqual(['/covers/b.jpg']));
            const cut = el<HTMLSelectElement>('print-cut');
            cut.value = 'bleed';
            cut.dispatchEvent(new Event('change'));
            try {
                await vi.waitFor(() => expect(lastPreviewPDF()[1].cut).toBe('bleed'));
            } finally {
                cut.value = 'border';
                cut.dispatchEvent(new Event('change'));
            }
            const header = el<HTMLInputElement>('print-header');
            const format = el<HTMLSelectElement>('print-format');
            format.value = 'fullpage';
            format.dispatchEvent(new Event('change'));
            header.value = 'Books';
            header.dispatchEvent(new Event('input'));
            try {
                await vi.waitFor(() => expect(lastPreviewPDF()[1]).toEqual(expect.objectContaining({format: 'fullpage', header: 'Books'})));
            } finally {
                header.value = '';
                header.dispatchEvent(new Event('input'));
                format.value = 'covers';
                format.dispatchEvent(new Event('change'));
            }
        });

        it('renders again when the font or Colour-in changes', async () => {
            const format = el<HTMLSelectElement>('print-format');
            format.value = 'checklist';
            format.dispatchEvent(new Event('change'));
            viewRadio('preview').click();
            try {
                await vi.waitFor(() => expect(lastPreviewPDF()[1]).toEqual(expect.objectContaining({format: 'checklist', font: 'go', colourIn: false})));
                pickFont('titan-one');
                await vi.waitFor(() => expect(lastPreviewPDF()[1]).toEqual(expect.objectContaining({font: 'titan-one', colourIn: false})));
                setColourIn(true);
                await vi.waitFor(() => expect(lastPreviewPDF()[1]).toEqual(expect.objectContaining({font: 'titan-one', colourIn: true})));
            } finally {
                pickFont('go');
                setColourIn(false);
                format.value = 'covers';
                format.dispatchEvent(new Event('change'));
            }
        });

        it('shows a message instead of a render when no cover is selected', async () => {
            el('select-none').click();
            viewRadio('preview').click();
            expect(el('print-preview-message').hidden).toBe(false);
            expect(el('print-preview-message').textContent).toBe('Select covers to preview them.');
            expect(el('print-sheet').querySelector('canvas')).toBeNull();
            await pause();
            expect(PreviewPDF).not.toHaveBeenCalled();
            cardCheck(1).click();
            await vi.waitFor(() => expect(lastPreviewPDF()[0]).toEqual(['/covers/b.jpg']));
            await vi.waitFor(() => expect(el('print-preview-message').hidden).toBe(true));
        });

        it('stops rendering when switched back to the gallery', async () => {
            viewRadio('preview').click();
            paperRadio('letter').click();
            await vi.waitFor(() => expect(lastPreviewPDF()[1].paper).toBe('letter'));
            const calls = vi.mocked(PreviewPDF).mock.calls.length;
            viewRadio('gallery').click();
            paperRadio('a5').click();
            cardCheck(0).click();
            await pause();
            expect(vi.mocked(PreviewPDF).mock.calls.length).toBe(calls);
            expect(el('print-preview').hidden).toBe(true);
        });

        it('shows "Loading preview…" over the preview while it renders, not once back on the gallery', async () => {
            const indicator = el('print-preview').querySelector<HTMLElement>('.preview-loading');
            expect(indicator).not.toBeNull();
            viewRadio('preview').click();
            expect(indicator?.dataset.active).toBe('true');
            expect(indicator?.textContent).toBe('Loading preview…');
            await vi.waitFor(() => expect(indicator?.dataset.active).toBe('false'));
            paperRadio('letter').click();
            expect(indicator?.dataset.active).toBe('true');
            viewRadio('gallery').click();
            expect(indicator?.dataset.active).toBe('false');
            expect(indicator?.textContent).toBe('');
        });

        it('renders again in a new language, only while the preview is shown', async () => {
            // Go prints the stub, card and credits labels in the UI language.
            viewRadio('preview').click();
            paperRadio('a5').click();
            await vi.waitFor(() => expect(lastPreviewPDF()[1].paper).toBe('a5'));
            const before = vi.mocked(PreviewPDF).mock.calls.length;
            try {
                await useLanguage('es');
                await vi.waitFor(() => expect(vi.mocked(PreviewPDF).mock.calls.length).toBe(before + 1));
                expect(lastPreviewPDF()[1].paper).toBe('a5');

                viewRadio('gallery').click();
                const shown = vi.mocked(PreviewPDF).mock.calls.length;
                await useLanguage('en');
                await pause();
                expect(vi.mocked(PreviewPDF).mock.calls.length).toBe(shown);
            } finally {
                await useLanguage('en');
            }
        });

        it('renders again when the printable style changes, only while the preview is shown', async () => {
            // Go reads the style from the saved settings, not the options.
            viewRadio('preview').click();
            paperRadio('a5').click();
            await vi.waitFor(() => expect(lastPreviewPDF()[1].paper).toBe('a5'));
            const before = vi.mocked(PreviewPDF).mock.calls.length;
            try {
                printTab.refreshPreview();
                await pause();
                expect(vi.mocked(PreviewPDF).mock.calls.length).toBe(before);

                printStyle = 'cozy';
                printTab.refreshPreview();
                await vi.waitFor(() => expect(vi.mocked(PreviewPDF).mock.calls.length).toBe(before + 1));
                expect(lastPreviewPDF()[1]).not.toHaveProperty('style');

                viewRadio('gallery').click();
                const shown = vi.mocked(PreviewPDF).mock.calls.length;
                printStyle = '';
                printTab.refreshPreview();
                await pause();
                expect(vi.mocked(PreviewPDF).mock.calls.length).toBe(shown);
            } finally {
                printStyle = '';
            }
        });

        it('switches with the arrow keys, one tab stop', () => {
            const gallery = viewRadio('gallery');
            expect(gallery.tabIndex).toBe(0);
            expect(viewRadio('preview').tabIndex).toBe(-1);
            gallery.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true}));
            expect(view()).toBe('preview');
            expect(el('print-preview').hidden).toBe(false);
            viewRadio('preview').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true, cancelable: true}));
            expect(view()).toBe('gallery');
            expect(el('gallery').hidden).toBe(false);
        });

        it('follows the language', async () => {
            await useLanguage('es');
            try {
                expect(Array.from(el('print-view').querySelectorAll('[role="radio"]'), (r) => r.textContent)).toEqual(['Elegir portadas', 'Vista previa']);
                expect(el('print-view').getAttribute('aria-label')).toBe('Vista');
            } finally {
                await useLanguage('en');
            }
        });
    });
});

describe('Print covers remembered options', () => {
    function el<T extends HTMLElement>(id: string): T {
        const node = document.getElementById(id);
        if (!node) throw new Error(`missing #${id}`);
        return node as T;
    }

    const mediaTypes = [
        main.MediaTypeInfo.createFrom({id: 'books', label: 'Books', dateLabel: 'Read on'}),
        main.MediaTypeInfo.createFrom({id: 'games', label: 'Games', dateLabel: 'Played on'}),
    ];
    const sizes = [
        {id: 'standard', label: 'Standard', coverHeight: 70, default: true},
        {id: 'large', label: 'Large', coverHeight: 100, default: false},
    ];
    const crops = [
        {id: 'none', label: 'None', usesSize: true, usesCut: true, frames: 1, default: true},
        {id: 'square', label: 'Square', usesSize: true, usesCut: true, frames: 1, default: false},
    ];

    beforeEach(() => {
        vi.mocked(SavePrintPrefs).mockClear();
        vi.mocked(PrintPages).mockClear();
    });

    // mount shows a fresh Print covers tab that remembers prefs, and waits
    // for its lists to load and the gallery to fill.
    async function mount(prefs?: Partial<settings.PrintPrefs>, showError: (message: string) => void = () => {}) {
        vi.mocked(PrintSizes).mockResolvedValueOnce(sizes.map((s) => main.PrintSizeInfo.createFrom(s)));
        vi.mocked(PrintCropModes).mockResolvedValueOnce(crops.map((c) => main.PrintCropModeInfo.createFrom(c)));
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
        const tab = initPrint({
            outputFolder: () => '/covers',
            showError,
            hideError: () => {},
            mediaTypes: () => mediaTypes,
            mediaType: () => 'books',
            previewDelay: 0,
            savedPrefs: prefs && settings.PrintPrefs.createFrom(prefs),
        });
        await vi.waitFor(() => expect(el<HTMLSelectElement>('print-size').options.length).toBe(sizes.length));
        await vi.waitFor(() => expect(el('print-font-list').children.length).toBe(fontList.length));
        tab.activate();
        await vi.waitFor(() => expect(el('gallery').children.length).toBe(coverList.length));
        return tab;
    }

    function checkedPaper(): string | undefined {
        return el('print-paper').querySelector<HTMLElement>('[aria-checked="true"]')?.dataset.value;
    }

    // lastOptions are the options of the latest PrintPages request, with
    // every cover selected.
    async function lastOptions(): Promise<sheet.Options> {
        el('select-all').click();
        await vi.waitFor(() => expect(PrintPages).toHaveBeenCalled());
        return vi.mocked(PrintPages).mock.lastCall![1];
    }

    it('restores every saved option', async () => {
        await mount({
            format: 'fullpage', media: 'games', size: 'large', crop: 'square', paper: 'b5', cut: 'bleed',
            credits: false, header: 'My shelf', font: 'titan-one', colourIn: true,
        });
        expect(el<HTMLSelectElement>('print-format').value).toBe('fullpage');
        expect(el<HTMLSelectElement>('print-media').value).toBe('games');
        expect(el<HTMLSelectElement>('print-size').value).toBe('large');
        expect(el<HTMLSelectElement>('print-crop').value).toBe('square');
        expect(checkedPaper()).toBe('b5');
        expect(el<HTMLSelectElement>('print-cut').value).toBe('bleed');
        expect(el<HTMLInputElement>('print-credits').checked).toBe(false);
        expect(el<HTMLInputElement>('print-header').value).toBe('My shelf');
        expect(el<HTMLInputElement>('print-colour-in').checked).toBe(true);
        // The header and lettering apply to a full page.
        expect(el('print-header-field').hidden).toBe(false);
        const opts = await lastOptions();
        expect(opts).toMatchObject({format: 'fullpage', paper: 'b5', header: 'My shelf', font: 'titan-one', colourIn: true, credits: false});
        expect(el<HTMLButtonElement>('export-pdf').disabled).toBe(false);
    });

    it('keeps following the Download tab without a saved media type', async () => {
        await mount({format: 'cards'});
        expect(el<HTMLSelectElement>('print-format').value).toBe('cards');
        expect(el<HTMLSelectElement>('print-media').value).toBe('books');
    });

    it('falls back to the defaults for ids no longer offered', async () => {
        await mount({
            format: 'gone', media: 'films', size: 'huge', crop: 'oval', paper: 'a3', cut: 'zigzag', font: 'nope',
        });
        expect(el<HTMLSelectElement>('print-format').value).toBe('covers');
        expect(el<HTMLSelectElement>('print-media').value).toBe('books');
        expect(el<HTMLSelectElement>('print-size').value).toBe('standard');
        expect(el<HTMLSelectElement>('print-crop').value).toBe('none');
        expect(checkedPaper()).toBe('a4');
        expect(el<HTMLSelectElement>('print-cut').value).toBe('border');
        expect(el<HTMLInputElement>('print-credits').checked).toBe(true);
        const opts = await lastOptions();
        expect(opts).toMatchObject({format: 'covers', size: 'standard', paper: 'a4', cut: 'border', credits: true});
        expect(el<HTMLButtonElement>('export-pdf').disabled).toBe(false);
    });

    it('starts with the defaults when nothing is saved', async () => {
        await mount();
        expect(el<HTMLSelectElement>('print-format').value).toBe('covers');
        expect(checkedPaper()).toBe('a4');
        expect(el<HTMLInputElement>('print-credits').checked).toBe(true);
    });

    it('saves nothing while starting up', async () => {
        await mount({format: 'cards', paper: 'letter'});
        await new Promise((r) => setTimeout(r, 10));
        expect(SavePrintPrefs).not.toHaveBeenCalled();
    });

    it('saves the ids on each change', async () => {
        await mount({format: 'cards', header: 'Old'});
        el<HTMLButtonElement>('print-paper').querySelector<HTMLButtonElement>('[data-value="letter"]')!.click();
        await vi.waitFor(() => expect(SavePrintPrefs).toHaveBeenCalledTimes(1));
        expect(vi.mocked(SavePrintPrefs).mock.lastCall![0]).toEqual(settings.PrintPrefs.createFrom({
            format: 'cards', media: '', size: 'standard', crop: 'none', paper: 'letter', cut: 'border',
            credits: true, header: 'Old', font: 'go', colourIn: false,
        }));

        const media = el<HTMLSelectElement>('print-media');
        media.value = 'games';
        media.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(vi.mocked(SavePrintPrefs).mock.lastCall![0].media).toBe('games'));

        const credits = el<HTMLInputElement>('print-credits');
        credits.click();
        await vi.waitFor(() => expect(vi.mocked(SavePrintPrefs).mock.lastCall![0].credits).toBe(false));

        const format = el<HTMLSelectElement>('print-format');
        format.value = 'covers';
        format.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(vi.mocked(SavePrintPrefs).mock.lastCall![0].format).toBe('covers'));
    });

    it('saves the size, crop, font and Colour-in on change', async () => {
        await mount({format: 'cards'});
        const size = el<HTMLSelectElement>('print-size');
        size.value = 'large';
        size.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(vi.mocked(SavePrintPrefs).mock.lastCall?.[0].size).toBe('large'));

        const crop = el<HTMLSelectElement>('print-crop');
        crop.value = 'square';
        crop.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(vi.mocked(SavePrintPrefs).mock.lastCall![0].crop).toBe('square'));

        el('print-font').click();
        el('print-font-list').querySelector<HTMLElement>('[role="option"][data-value="titan-one"]')!.click();
        await vi.waitFor(() => expect(vi.mocked(SavePrintPrefs).mock.lastCall![0].font).toBe('titan-one'));

        el<HTMLInputElement>('print-colour-in').click();
        await vi.waitFor(() => expect(vi.mocked(SavePrintPrefs).mock.lastCall![0].colourIn).toBe(true));
    });

    it('saves the header on change, not on every keystroke', async () => {
        await mount({format: 'fullpage'});
        const header = el<HTMLInputElement>('print-header');
        header.value = 'My';
        header.dispatchEvent(new Event('input'));
        header.value = 'My list ';
        header.dispatchEvent(new Event('input'));
        await new Promise((r) => setTimeout(r, 10));
        expect(SavePrintPrefs).not.toHaveBeenCalled();
        header.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(SavePrintPrefs).toHaveBeenCalledTimes(1));
        expect(vi.mocked(SavePrintPrefs).mock.lastCall![0].header).toBe('My list');
    });

    it('still exports the cover sheet when the print formats fail to load', async () => {
        const showError = vi.fn();
        vi.mocked(PrintFormats).mockRejectedValueOnce(new Error('no formats'));
        await mount(undefined, showError);
        expect(showError).toHaveBeenCalledWith('Could not load print formats: no formats');
        const format = el<HTMLSelectElement>('print-format');
        expect(Array.from(format.options, (o) => o.value)).toEqual(['covers']);
        expect(format.value).toBe('covers');
        el('select-all').click();
        await vi.waitFor(() => expect(PrintPages).toHaveBeenCalled());
        expect(vi.mocked(PrintPages).mock.lastCall![1]).toMatchObject({format: 'covers'});
        expect(el<HTMLButtonElement>('export-pdf').disabled).toBe(false);
    });

    it('logs a failed save without showing an error', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const showError = vi.fn();
        vi.mocked(SavePrintPrefs).mockRejectedValueOnce(new Error('disk full'));
        await mount(undefined, showError);
        el<HTMLButtonElement>('print-paper').querySelector<HTMLButtonElement>('[data-value="a5"]')!.click();
        await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('disk full')));
        expect(showError).not.toHaveBeenCalled();
        warn.mockRestore();
    });
});

describe('Print covers view', () => {
    function el<T extends HTMLElement>(id: string): T {
        const node = document.getElementById(id);
        if (!node) throw new Error(`missing #${id}`);
        return node as T;
    }

    const mediaTypes = [
        main.MediaTypeInfo.createFrom({id: 'books', label: 'Books', dateLabel: 'Read on'}),
        main.MediaTypeInfo.createFrom({id: 'games', label: 'Games', dateLabel: 'Played on'}),
    ];
    const sizes = [
        {id: 'standard', label: 'Standard', coverHeight: 70, default: true},
        {id: 'large', label: 'Large', coverHeight: 100, default: false},
    ];
    const crops = [
        {id: 'none', label: 'None', usesSize: true, usesCut: true, frames: 1, default: true},
        {id: 'square', label: 'Square', usesSize: true, usesCut: true, frames: 1, default: false},
    ];

    beforeEach(() => {
        vi.mocked(SavePrintPrefs).mockClear();
        vi.mocked(PrintPages).mockClear();
    });

    // mount shows a fresh Print covers tab with the view and the remembered
    // prefs, and waits for its lists to load.
    async function mount(view: View, prefs?: Partial<settings.PrintPrefs>) {
        vi.mocked(PrintSizes).mockResolvedValueOnce(sizes.map((s) => main.PrintSizeInfo.createFrom(s)));
        vi.mocked(PrintCropModes).mockResolvedValueOnce(crops.map((c) => main.PrintCropModeInfo.createFrom(c)));
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
        const tab = initPrint({
            outputFolder: () => '/covers',
            showError: () => {},
            hideError: () => {},
            mediaTypes: () => mediaTypes,
            mediaType: () => 'books',
            previewDelay: 0,
            savedPrefs: prefs && settings.PrintPrefs.createFrom(prefs),
            view,
        });
        await vi.waitFor(() => expect(el('print-font-list').children.length).toBe(fontList.length));
        tab.activate();
        await vi.waitFor(() => expect(el('gallery').children.length).toBe(coverList.length));
        return tab;
    }

    const options = (id: string) => Array.from(el<HTMLSelectElement>(id).options, (o) => o.value);
    const papers = () => Array.from(el('print-paper').querySelectorAll<HTMLElement>('[role="radio"]'), (r) => r.dataset.value);
    const checkedPaper = () => el('print-paper').querySelector<HTMLElement>('[aria-checked="true"]')?.dataset.value;
    const choose = (id: string, value: string) => {
        const select = el<HTMLSelectElement>(id);
        select.value = value;
        select.dispatchEvent(new Event('change'));
    };

    it('offers only the items the view shows', async () => {
        await mount({hidden: {format: ['spines', 'stubs'], size: ['large'], crop: ['square'], paper: ['letter'], cut: ['bleed']}});
        expect(options('print-format')).toEqual(['covers', 'cards', 'fullpage', 'checklist', 'polaroid']);
        expect(options('print-size')).toEqual(['standard']);
        expect(options('print-crop')).toEqual(['none']);
        expect(papers()).toEqual(['a4', 'a5', 'b5']);
        expect(options('print-cut')).toEqual(['border', 'none']);
        // The size keeps its label, with the count.
        expect(el<HTMLSelectElement>('print-size').options[0].textContent).toContain('70 mm');
    });

    it('keeps every media type for the cards', async () => {
        await mount({hiddenSections: ['download'], hidden: {media: ['games']}}, {format: 'cards'});
        expect(options('print-media')).toEqual(['books', 'games']);
    });

    it('falls back from hidden remembered options to the defaults, saving nothing', async () => {
        await mount(
            {hidden: {format: ['cards'], size: ['large'], crop: ['square'], paper: ['letter'], cut: ['bleed']}},
            {format: 'cards', size: 'large', crop: 'square', paper: 'letter', cut: 'bleed'},
        );
        expect(el<HTMLSelectElement>('print-format').value).toBe('covers');
        expect(el<HTMLSelectElement>('print-size').value).toBe('standard');
        expect(el<HTMLSelectElement>('print-crop').value).toBe('none');
        expect(checkedPaper()).toBe('a4');
        expect(el<HTMLSelectElement>('print-cut').value).toBe('border');
        el('select-all').click();
        await vi.waitFor(() => expect(PrintPages).toHaveBeenCalled());
        expect(vi.mocked(PrintPages).mock.lastCall![1]).toMatchObject({format: 'covers', size: 'standard', paper: 'a4', cut: 'border'});
        expect(el<HTMLButtonElement>('export-pdf').disabled).toBe(false);
        await new Promise((r) => setTimeout(r, 10));
        expect(SavePrintPrefs).not.toHaveBeenCalled();
    });

    it('picks the first shown item when the default is hidden', async () => {
        await mount({hidden: {format: ['covers'], size: ['standard'], paper: ['a4'], cut: ['border']}});
        expect(el<HTMLSelectElement>('print-format').value).toBe('cards');
        expect(el<HTMLSelectElement>('print-size').value).toBe('large');
        expect(checkedPaper()).toBe('letter');
        expect(el<HTMLSelectElement>('print-cut').value).toBe('bleed');
    });

    it('keeps the default when a whole list is hidden', async () => {
        await mount({hidden: {paper: ['a4', 'letter', 'a5', 'b5'], format: formatList.map((f) => f.id)}});
        expect(papers()).toEqual(['a4']);
        expect(options('print-format')).toEqual(['covers']);
    });

    it('applies a new view live, keeping the choices still shown', async () => {
        const tab = await mount(undefined, {format: 'fullpage', paper: 'b5', cut: 'bleed'});
        choose('print-cut', 'none');
        await vi.waitFor(() => expect(SavePrintPrefs).toHaveBeenCalledTimes(1));
        vi.mocked(SavePrintPrefs).mockClear();

        tab.applyView({hidden: {format: ['checklist'], paper: ['b5']}});
        expect(options('print-format')).not.toContain('checklist');
        expect(el<HTMLSelectElement>('print-format').value).toBe('fullpage');
        expect(papers()).toEqual(['a4', 'letter', 'a5']);
        expect(checkedPaper()).toBe('a4');
        expect(el<HTMLSelectElement>('print-cut').value).toBe('none');

        // Showing everything again keeps the current choices.
        tab.applyView(undefined);
        expect(papers()).toEqual(['a4', 'letter', 'a5', 'b5']);
        expect(checkedPaper()).toBe('a4');
        expect(options('print-format')).toContain('checklist');
        await new Promise((r) => setTimeout(r, 10));
        expect(SavePrintPrefs).not.toHaveBeenCalled();
    });

    it('falls back live to the remembered option, else the shown default, and updates the fields', async () => {
        const tab = await mount(undefined, {format: 'fullpage', cut: 'bleed'});
        choose('print-format', 'checklist');
        choose('print-cut', 'none');
        expect(el('print-header-field').hidden).toBe(false);

        // The current choice is hidden: the remembered one is shown.
        tab.applyView({hidden: {format: ['checklist'], cut: ['none']}});
        expect(el<HTMLSelectElement>('print-format').value).toBe('fullpage');
        expect(el<HTMLSelectElement>('print-cut').value).toBe('bleed');

        // Both hidden: the shown default, with its fields.
        tab.applyView({hidden: {format: ['checklist', 'fullpage'], cut: ['none', 'bleed']}});
        expect(el<HTMLSelectElement>('print-format').value).toBe('covers');
        expect(el<HTMLSelectElement>('print-cut').value).toBe('border');
        expect(el('print-header-field').hidden).toBe(true);
        expect(el('print-size-field').hidden).toBe(false);
    });

    it('applies the same view again without changing anything', async () => {
        const view: View = {hidden: {paper: ['a5']}};
        const tab = await mount(view);
        el('print-paper').querySelector<HTMLButtonElement>('[data-value="letter"]')!.click();
        await vi.waitFor(() => expect(SavePrintPrefs).toHaveBeenCalledTimes(1));
        const radio = el('print-paper').querySelector('[data-value="letter"]');
        tab.applyView({hidden: {paper: ['a5']}});
        tab.applyView(view);
        expect(checkedPaper()).toBe('letter');
        // The radios were not rebuilt.
        expect(el('print-paper').querySelector('[data-value="letter"]')).toBe(radio);
        await new Promise((r) => setTimeout(r, 10));
        expect(SavePrintPrefs).toHaveBeenCalledTimes(1);
    });

    it('keeps the view across a language change', async () => {
        await mount({hidden: {paper: ['letter'], format: ['stubs']}});
        await useLanguage('es');
        try {
            expect(papers()).toEqual(['a4', 'a5', 'b5']);
            expect(options('print-format')).not.toContain('stubs');
        } finally {
            await useLanguage('en');
        }
    });
});

describe('Print covers page count', () => {
    function el<T extends HTMLElement>(id: string): T {
        const node = document.getElementById(id);
        if (!node) throw new Error(`missing #${id}`);
        return node as T;
    }

    // Two papers with different counts, so a stale count shows: A5 fits
    // fewer covers, fewer squares and fewer checklist rows below a header.
    const papers = [
        {id: 'a4', label: 'A4', width: 210, height: 297, default: true, cover: 25, large: 9, square: 15, squareLarge: 6, rows: 25, headerRows: 20},
        {id: 'a5', label: 'A5', width: 148, height: 210, default: false, cover: 12, large: 4, square: 6, squareLarge: 2, rows: 12, headerRows: 10},
    ].map((p) => main.PrintPaperInfo.createFrom({
        id: p.id, label: p.label, width: p.width, height: p.height, default: p.default,
        perPage: {covers: {standard: p.cover, large: p.large}, checklist: {'': p.rows}},
        headerPerPage: {checklist: p.headerRows},
        squarePerPage: {covers: {standard: p.square, large: p.squareLarge}},
        cropPerPage: {},
    }));
    const sizes = [
        {id: 'standard', label: 'Standard', coverHeight: 70, default: true},
        {id: 'large', label: 'Large', coverHeight: 100, default: false},
    ].map((s) => main.PrintSizeInfo.createFrom(s));
    const coversOf = (n: number, from = 1) => Array.from({length: n}, (_, i) => main.CoverView.createFrom({
        path: `/covers/${from + i}.jpg`, name: `${from + i}.jpg`, width: 400, height: 600, thumbUrl: String(from + i),
    }));

    // A PrintPages request the test answers when it chooses.
    interface Request {
        paths: string[];
        opts: sheet.Options;
        resolve: (info: main.PrintPagesInfo) => void;
        reject: (err: Error) => void;
    }
    let requests: Request[] = [];

    beforeEach(() => {
        requests = [];
        vi.mocked(PrintPages).mockImplementation((paths, opts) => new Promise((resolve, reject) => {
            requests.push({paths, opts, resolve, reject});
        }));
        vi.mocked(ExportPDF).mockClear();
    });

    afterEach(() => {
        vi.mocked(PrintPages).mockImplementation(async () => main.PrintPagesInfo.createFrom({pages: 1, allSquare: false, widePerPage: null}));
    });

    // mount shows a fresh Print covers tab listing n covers, and waits for
    // its lists to load and the gallery to fill.
    async function mount(n: number, showError: (message: string) => void = () => {}) {
        vi.mocked(PrintPapers).mockResolvedValueOnce(papers);
        vi.mocked(PrintSizes).mockResolvedValueOnce(sizes);
        vi.mocked(ListCovers).mockResolvedValueOnce(coversOf(n));
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
        const tab = initPrint({
            outputFolder: () => '/covers',
            showError,
            hideError: () => {},
            mediaTypes: () => [],
            mediaType: () => 'books',
            previewDelay: 0,
        });
        await vi.waitFor(() => expect(el<HTMLSelectElement>('print-size').options.length).toBe(sizes.length));
        await vi.waitFor(() => expect(el('print-paper').querySelectorAll('[role="radio"]').length).toBe(papers.length));
        tab.activate();
        await vi.waitFor(() => expect(el('gallery').children.length).toBe(n));
        return tab;
    }

    const info = (pages: number, shape: Partial<main.PrintPagesInfo> = {}) =>
        main.PrintPagesInfo.createFrom({pages, allSquare: false, exact: true, widePerPage: null, ...shape});

    // latest is the latest PrintPages request.
    function latest(): Request {
        const last = requests[requests.length - 1];
        if (!last) throw new Error('no PrintPages request');
        return last;
    }

    // settle lets the answers already given reach the page.
    const settle = () => new Promise((r) => setTimeout(r, 0));

    const selection = () => el('selection').textContent;

    function sizeOption(id: string): string | null {
        return el<HTMLSelectElement>('print-size').querySelector(`option[value="${id}"]`)!.textContent;
    }

    function choose(id: string, value: string) {
        const select = el<HTMLSelectElement>(id);
        select.value = value;
        select.dispatchEvent(new Event('change'));
    }

    function pickPaper(id: string) {
        el('print-paper').querySelector<HTMLButtonElement>(`[role="radio"][data-value="${id}"]`)!.click();
    }

    // uncheck deselects the nth cover of the gallery.
    function uncheck(n: number) {
        el('gallery').querySelectorAll<HTMLInputElement>('.card-check')[n].click();
    }

    function typeHeader(text: string) {
        const header = el<HTMLInputElement>('print-header');
        header.value = text;
        header.dispatchEvent(new Event('input'));
    }

    describe('request sequencing', () => {
        // twoRequests selects both covers, then only the second, leaving
        // both counts unanswered: the older one for two covers, the
        // latest one for one.
        async function twoRequests(): Promise<[older: Request, newer: Request]> {
            await mount(2);
            el('select-all').click();
            const older = latest();
            uncheck(0);
            const newer = latest();
            expect(older.paths).toEqual(['/covers/1.jpg', '/covers/2.jpg']);
            expect(newer.paths).toEqual(['/covers/2.jpg']);
            return [older, newer];
        }

        it('keeps the newer page count when an older answer arrives last', async () => {
            const [older, newer] = await twoRequests();
            newer.resolve(info(7));
            await vi.waitFor(() => expect(selection()).toBe('1 selected · 7 pages'));
            older.resolve(info(99));
            await settle();
            expect(selection()).toBe('1 selected · 7 pages');
        });

        it('ignores an older answer that arrives first', async () => {
            const [older, newer] = await twoRequests();
            older.resolve(info(99));
            await settle();
            // The estimate, until the latest request is answered.
            expect(selection()).toBe('1 selected · 1 page');
            newer.resolve(info(7));
            await vi.waitFor(() => expect(selection()).toBe('1 selected · 7 pages'));
        });

        it('ignores an older failure, and retries the latest request once it fails', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            try {
                const [older, newer] = await twoRequests();
                const sent = requests.length;
                older.reject(new Error('busy'));
                await settle();
                // The latest request is still the one in flight: not sent again.
                choose('print-size', 'standard');
                expect(requests.length).toBe(sent);
                expect(warn).not.toHaveBeenCalled();

                newer.reject(new Error('busy'));
                await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('busy')));
                choose('print-size', 'standard');
                expect(requests.length).toBe(sent + 1);
                expect(latest().paths).toEqual(['/covers/2.jpg']);
                latest().resolve(info(5));
                await vi.waitFor(() => expect(selection()).toBe('1 selected · 5 pages'));
            } finally {
                warn.mockRestore();
            }
        });

        // reload lists the covers again, from /old then from /new, and
        // returns both listings unanswered.
        async function twoListings(tab: Awaited<ReturnType<typeof mount>>) {
            const listings: Array<{resolve: (c: main.CoverView[]) => void; reject: (err: Error) => void}> = [];
            vi.mocked(ListCovers).mockImplementation(() => new Promise((resolve, reject) => listings.push({resolve, reject})));
            try {
                tab.showFolder('/old');
                tab.activate();
                tab.showFolder('/new');
                tab.activate();
            } finally {
                vi.mocked(ListCovers).mockImplementation(async () => coverList.map((c) => main.CoverView.createFrom(c)));
            }
            expect(vi.mocked(ListCovers).mock.calls.slice(-2).map(([dir]) => dir)).toEqual(['/old', '/new']);
            return listings;
        }

        const names = () => Array.from(el('gallery').querySelectorAll('.card-name'), (n) => n.textContent);

        it('keeps the newer listing when an older one arrives last', async () => {
            const tab = await mount(2);
            const [older, newer] = await twoListings(tab);
            newer.resolve(coversOf(1, 9));
            await vi.waitFor(() => expect(names()).toEqual(['9.jpg']));
            expect(el('gallery').hasAttribute('aria-busy')).toBe(false);
            older.resolve(coversOf(3));
            await settle();
            expect(names()).toEqual(['9.jpg']);
            expect(el<HTMLInputElement>('print-dir').value).toBe('/new');
        });

        it('ignores an older listing that fails after a newer one', async () => {
            const showError = vi.fn();
            const tab = await mount(2, showError);
            const [older, newer] = await twoListings(tab);
            // Busy until the latest listing arrives.
            older.reject(new Error('gone'));
            await settle();
            expect(el('gallery').getAttribute('aria-busy')).toBe('true');
            newer.resolve(coversOf(1, 9));
            await vi.waitFor(() => expect(names()).toEqual(['9.jpg']));
            expect(el('gallery').hasAttribute('aria-busy')).toBe(false);
            expect(showError).not.toHaveBeenCalled();
        });
    });

    describe('header', () => {
        it('leaves room for fewer checklist rows', async () => {
            await mount(21);
            choose('print-format', 'checklist');
            el('select-all').click();
            // The estimate: 25 rows a page, 20 below a header.
            expect(selection()).toBe('21 selected · 1 page');
            typeHeader('My list');
            expect(selection()).toBe('21 selected · 2 pages');
            expect(latest().opts.header).toBe('My list');
            latest().resolve(info(3));
            await vi.waitFor(() => expect(selection()).toBe('21 selected · 3 pages'));
            // Without the header, the count of no header again.
            typeHeader('');
            expect(selection()).toBe('21 selected · 1 page');
            expect(latest().opts.header).toBe('');
        });

        it('counts a blank header as none', async () => {
            await mount(21);
            choose('print-format', 'checklist');
            el('select-all').click();
            const sent = requests.length;
            typeHeader('   ');
            expect(selection()).toBe('21 selected · 1 page');
            expect(requests.length).toBe(sent);
        });

        it('never changes the count of a format without one', async () => {
            await mount(21);
            choose('print-format', 'covers');
            el('select-all').click();
            const sent = requests.length;
            typeHeader('My list');
            expect(selection()).toBe('21 selected · 1 page');
            expect(requests.length).toBe(sent);
        });
    });

    describe('paper', () => {
        it('relabels the size options and the toolbar page count', async () => {
            await mount(13);
            el('select-all').click();
            expect(sizeOption('standard')).toBe('Standard · 70 mm (25 per page)');
            expect(sizeOption('large')).toBe('Large · 100 mm (9 per page)');
            expect(selection()).toBe('13 selected · 1 page');

            pickPaper('a5');
            expect(sizeOption('standard')).toBe('Standard · 70 mm (12 per page)');
            expect(sizeOption('large')).toBe('Large · 100 mm (4 per page)');
            expect(selection()).toBe('13 selected · 2 pages');
            expect(latest().opts).toEqual(expect.objectContaining({paper: 'a5', size: 'standard'}));

            choose('print-size', 'large');
            expect(selection()).toBe('13 selected · 4 pages');
            el('export-pdf').click();
            await vi.waitFor(() => expect(ExportPDF).toHaveBeenCalled());
            expect(vi.mocked(ExportPDF).mock.lastCall![2]).toEqual(expect.objectContaining({paper: 'a5', size: 'large'}));
        });
    });

    describe('selection shape', () => {
        it('labels the sizes with wide counts only on the paper they were counted for', async () => {
            await mount(2);
            el('select-all').click();
            expect(latest().opts.paper).toBe('a4');
            latest().resolve(info(1, {widePerPage: {standard: 10, large: 3}}));
            await vi.waitFor(() => expect(sizeOption('standard')).toBe('Standard · 70 mm (10 per page)'));

            // Until A5 is counted, its 2:3 counts, not A4's wide ones.
            pickPaper('a5');
            expect(sizeOption('standard')).toBe('Standard · 70 mm (12 per page)');
            expect(sizeOption('large')).toBe('Large · 100 mm (4 per page)');
            latest().resolve(info(1, {widePerPage: {standard: 5}}));
            await vi.waitFor(() => expect(sizeOption('standard')).toBe('Standard · 70 mm (5 per page)'));
            expect(sizeOption('large')).toBe('Large · 100 mm (4 per page)');

            pickPaper('a4');
            expect(sizeOption('standard')).toBe('Standard · 70 mm (25 per page)');
        });

        it('keeps the square counts on another paper while the selection is the same', async () => {
            await mount(2);
            el('select-all').click();
            latest().resolve(info(1, {allSquare: true}));
            await vi.waitFor(() => expect(sizeOption('standard')).toBe('Standard · 70 mm (15 per page)'));

            pickPaper('a5');
            expect(sizeOption('standard')).toBe('Standard · 70 mm (6 per page)');
            expect(sizeOption('large')).toBe('Large · 100 mm (2 per page)');
            // Another selection may not be square: the 2:3 counts until it is counted.
            uncheck(0);
            expect(sizeOption('standard')).toBe('Standard · 70 mm (12 per page)');
        });
    });
});

describe('sizeDetail', () => {
    afterEach(async () => {
        await useLanguage('en');
    });

    const mini = main.PrintSizeInfo.createFrom({id: 'mini', label: 'Mini', coverHeight: 25});

    it('is the height in centimetres and, once known, the count a page', async () => {
        expect(sizeDetail(mini, 81)).toBe('2.5 cm · 81/page');
        expect(sizeDetail(mini)).toBe('2.5 cm');
        await useLanguage('es');
        expect(sizeDetail(mini, 81)).toBe('2,5 cm · 81/pág.');
    });

    it('is the count alone without a height', () => {
        const bare = main.PrintSizeInfo.createFrom({id: 'x', label: 'X', coverHeight: 0});
        expect(sizeDetail(bare, 9)).toBe('9/page');
        expect(sizeDetail(bare)).toBeUndefined();
    });
});

describe('Print covers look', () => {
    function el<T extends HTMLElement>(id: string): T {
        const node = document.getElementById(id);
        if (!node) throw new Error(`missing #${id}`);
        return node as T;
    }

    const crops = [
        {id: 'none', label: 'None', usesSize: true, usesCut: true, frames: 1, default: true},
        {id: 'square', label: 'Square', usesSize: true, usesCut: true, frames: 1, default: false},
    ];
    let goToDownload: Mock<() => void>;

    // mount shows a fresh tab on a folder with images (or the listing
    // given) and waits for its lists to load.
    async function mount(listing?: () => Promise<main.CoverView[]>) {
        vi.mocked(PrintCropModes).mockResolvedValueOnce(crops.map((c) => main.PrintCropModeInfo.createFrom(c)));
        if (listing) vi.mocked(ListCovers).mockImplementationOnce(listing);
        const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
        document.body.innerHTML = html.slice(html.indexOf('<body>') + '<body>'.length, html.indexOf('</body>'));
        goToDownload = vi.fn<() => void>();
        const tab = initPrint({
            outputFolder: () => '/covers',
            showError: () => {},
            hideError: () => {},
            mediaTypes: () => [],
            mediaType: () => 'books',
            previewDelay: 0,
            goToDownload,
        });
        await vi.waitFor(() => expect(el<HTMLSelectElement>('print-format').options.length).toBe(formatList.length));
        await vi.waitFor(() => expect(el('print-font-list').children.length).toBe(fontList.length));
        tab.activate();
        return tab;
    }

    function tiles(): HTMLButtonElement[] {
        return Array.from(el('print-format-tiles').querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    }

    function tile(id: string): HTMLButtonElement {
        const node = tiles().find((t) => t.dataset.value === id);
        if (!node) throw new Error(`missing tile ${id}`);
        return node;
    }

    function chooseFormat(id: string) {
        tile(id).click();
    }

    afterEach(async () => {
        clearToasts();
        await useLanguage('en');
    });

    describe('format tiles', () => {
        beforeEach(async () => {
            await mount();
        });

        it('show one picture tile per format, with its sketch and what it prints as a tooltip', () => {
            expect(el('print-format-tiles').getAttribute('role')).toBe('radiogroup');
            expect(el('print-format').hidden).toBe(true);
            const select = el<HTMLSelectElement>('print-format');
            expect(tiles().map((t) => t.dataset.value)).toEqual(formatList.map((f) => f.id));
            for (const [i, node] of tiles().entries()) {
                const id = node.dataset.value!;
                expect(node.classList.contains('format-tile'), id).toBe(true);
                expect(node.querySelector('svg.sketch')?.getAttribute('data-sketch'), id).toBe(id);
                expect(node.querySelector('svg.sketch')?.getAttribute('aria-hidden'), id).toBe('true');
                expect(node.textContent, id).toBe(select.options[i].textContent);
                expect(node.title, id).toBe(en[`print.formatTip.${id}` as keyof typeof en]);
            }
            expect(tile('covers').getAttribute('aria-checked')).toBe('true');
        });

        it('choose the format like the select did, showing its options', () => {
            chooseFormat('checklist');
            expect(el<HTMLSelectElement>('print-format').value).toBe('checklist');
            expect(tile('checklist').getAttribute('aria-checked')).toBe('true');
            expect(tile('covers').getAttribute('aria-checked')).toBe('false');
            expect(el('print-header-field').hidden).toBe(false);
            expect(el('print-crop-field').hidden).toBe(true);
            chooseFormat('covers');
            expect(el('print-header-field').hidden).toBe(true);
            expect(el('print-crop-field').hidden).toBe(false);
        });

        it('move with the arrow keys, keeping focus on the chosen tile', () => {
            tile('covers').focus();
            tile('covers').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true}));
            expect(el<HTMLSelectElement>('print-format').value).toBe('cards');
            expect(document.activeElement).toBe(tile('cards'));
            expect(el('print-media-field').hidden).toBe(false);
            tile('cards').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true, cancelable: true}));
            expect(el<HTMLSelectElement>('print-format').value).toBe('covers');
        });

        it('describe the formats in the language', async () => {
            await useLanguage('es');
            expect(tile('polaroid').title).toBe(es['print.formatTip.polaroid']);
        });
    });

    describe('cover size', () => {
        beforeEach(async () => {
            await mount();
        });

        it('is a segmented control showing the height and how many fit on a page', () => {
            const group = el('print-size-options');
            expect(group.classList.contains('segmented')).toBe(true);
            expect(group.getAttribute('aria-labelledby')).toBe('print-size-label');
            const radio = group.querySelector<HTMLButtonElement>('[role="radio"][data-value="standard"]')!;
            expect(radio.getAttribute('aria-checked')).toBe('true');
            expect(radio.querySelector('.radio-label')?.textContent).toBe('Standard');
            expect(radio.querySelector('.radio-detail')?.textContent).toBe('7 cm · 25/page');
            expect(radio.hasAttribute('title')).toBe(false);
        });

        it('is disabled, without a count, for a format without sizes', () => {
            chooseFormat('cards');
            const radio = el('print-size-options').querySelector<HTMLButtonElement>('[role="radio"]')!;
            expect(radio.disabled).toBe(true);
            expect(radio.querySelector('.radio-detail')?.textContent).toBe('7 cm');
            chooseFormat('covers');
            expect(el('print-size-options').querySelector<HTMLButtonElement>('[role="radio"]')!.disabled).toBe(false);
        });
    });

    describe('gallery', () => {
        beforeEach(async () => {
            await mount();
            await vi.waitFor(() => expect(el('gallery').children.length).toBe(coverList.length));
        });

        it('gives each cover a tick sticker and its file name as a tooltip', () => {
            const card = el('gallery').children[0] as HTMLLIElement;
            const tick = card.querySelector<HTMLElement>('.card-thumb > .card-tick');
            expect(tick?.getAttribute('aria-hidden')).toBe('true');
            expect(tick?.querySelector('svg.icon')).not.toBeNull();
            expect(card.querySelector('.card-label')?.getAttribute('title')).toBe('a.jpg\n400 × 600 px');
            expect(card.querySelector('.card-name')?.textContent).toBe('a.jpg');
            card.querySelector<HTMLInputElement>('.card-check')!.click();
            expect(card.classList.contains('selected')).toBe(true);
        });

        it('says how picking works above the covers, in the gallery only', async () => {
            expect(el('print-hint').hidden).toBe(false);
            expect(el('print-hint').textContent).toBe('Click a cover to pick it. Hover to see its file name.');
            el('print-view').querySelector<HTMLButtonElement>('[data-value="preview"]')!.click();
            expect(el('print-hint').hidden).toBe(true);
            el('print-view').querySelector<HTMLButtonElement>('[data-value="gallery"]')!.click();
            expect(el('print-hint').hidden).toBe(false);
        });

        it('notes the centre crop only for a crop mode', () => {
            const crop = el<HTMLSelectElement>('print-crop');
            expect(el('print-crop-note').hidden).toBe(true);
            crop.value = 'square';
            crop.dispatchEvent(new Event('change'));
            expect(el('print-crop-note').hidden).toBe(false);
            chooseFormat('cards');
            expect(el('print-crop-note').hidden).toBe(true);
            chooseFormat('covers');
            crop.value = 'none';
            crop.dispatchEvent(new Event('change'));
            expect(el('print-crop-note').hidden).toBe(true);
        });
    });

    describe('empty gallery', () => {
        it('shows the doodle, what to do and two ways out for a folder without images', async () => {
            await mount(async () => []);
            await vi.waitFor(() => expect(el('gallery-empty').hidden).toBe(false));
            const empty = el('gallery-empty');
            expect(empty.querySelector('svg.doodle')?.getAttribute('aria-hidden')).toBe('true');
            expect(el('gallery-empty-title').textContent).toBe('No covers here yet');
            expect(el('gallery-empty-text').textContent).toBe('Download some first, or choose a folder that already has images.');
            expect(el('gallery').hidden).toBe(true);
            expect(el('print-hint').hidden).toBe(true);
            expect(el('go-download').hidden).toBe(false);
            el('go-download').click();
            expect(goToDownload).toHaveBeenCalledTimes(1);
            vi.mocked(ChooseFolder).mockResolvedValueOnce('');
            el('empty-browse').click();
            expect(ChooseFolder).toHaveBeenCalledWith('/covers');
            await useLanguage('es');
            expect(el('gallery-empty-title').textContent).toBe(es['print.emptyFolder']);
            expect(el('gallery-empty-text').textContent).toBe(es['print.emptyFolderText']);
        });

        it('says there is nothing to show when the folder cannot be listed', async () => {
            await mount(async () => {
                throw new Error('denied');
            });
            await vi.waitFor(() => expect(el('gallery-empty-title').textContent).toBe('No images to show'));
            expect(el('gallery-empty').hidden).toBe(false);
            expect(el('gallery-empty-text').hidden).toBe(true);
            expect(el('go-download').hidden).toBe(true);
            expect(el('empty-browse').hidden).toBe(false);
        });
    });

    describe('Save PDF', () => {
        beforeEach(async () => {
            await mount();
            await vi.waitFor(() => expect(el('gallery').children.length).toBe(coverList.length));
            el('select-all').click();
        });

        it('is the printer button with its tooltip and Ctrl+P shortcut', () => {
            const button = el('export-pdf');
            expect(button.classList.contains('primary')).toBe(true);
            expect(button.textContent).toBe('Save PDF');
            expect(button.dataset.shortcut).toBe('Ctrl+P');
            expect(button.dataset.icon).toBe('printer');
            expect(button.dataset.i18nTitle).toBe('print.savePdfTitle');
        });

        it('toasts the saved PDF with Open PDF, keeping the status line', async () => {
            el('export-pdf').click();
            await vi.waitFor(() => expect(document.querySelector('.toast')).not.toBeNull());
            const toast = document.querySelector<HTMLElement>('.toast')!;
            expect(toast.textContent).toContain('PDF saved');
            expect(toast.textContent).toContain('covers_A4.pdf: 2 covers on 1 page');
            expect(el('export-status').textContent).toBe('Saved covers_A4.pdf: 2 covers on 1 page');
            expect(el('open-pdf').hidden).toBe(false);
            const open = Array.from(toast.querySelectorAll('button')).find((b) => b.textContent === 'Open PDF');
            expect(open).toBeTruthy();
            vi.mocked(OpenFile).mockClear();
            open!.click();
            expect(OpenFile).toHaveBeenCalledWith('/out/covers_A4.pdf');
        });

        it('toasts nothing when the save dialog is cancelled or saving fails', async () => {
            vi.mocked(ExportPDF).mockResolvedValueOnce('');
            el('export-pdf').click();
            await vi.waitFor(() => expect(el<HTMLButtonElement>('export-pdf').disabled).toBe(false));
            vi.mocked(ExportPDF).mockRejectedValueOnce(new Error('disk full'));
            el('export-pdf').click();
            await vi.waitFor(() => expect(ExportPDF).toHaveBeenCalledTimes(2));
            await vi.waitFor(() => expect(el<HTMLButtonElement>('export-pdf').disabled).toBe(false));
            expect(document.querySelector('.toast')).toBeNull();
        });
    });

    describe('lettering card', () => {
        beforeEach(async () => {
            vi.mocked(ExportPDF).mockClear();
            await mount();
        });

        it('is hidden for a format without lettering', () => {
            expect(el('print-group-lettering').classList.contains('lettering-card')).toBe(true);
            expect(el('print-lettering-specimen').hidden).toBe(true);
            chooseFormat('polaroid');
            expect(el('print-lettering-specimen').hidden).toBe(true);
        });

        it('shows the header in the chosen font, its style and Colour-in', () => {
            chooseFormat('fullpage');
            expect(el('print-lettering-specimen').hidden).toBe(false);
            const sample = el('print-lettering-sample');
            expect(sample.textContent).toBe('Books of 2026');
            expect(sample.style.fontFamily).toBe(fontFamily('go'));
            expect(el('print-lettering-meta').textContent).toBe(`${el('print-lettering-meta').textContent?.split(' · ')[0]} · outlines off`);
            const header = el<HTMLInputElement>('print-header');
            header.value = 'My shelf';
            header.dispatchEvent(new Event('input'));
            expect(sample.textContent).toBe('My shelf');
            el('print-font').click();
            el('print-font-list').querySelector<HTMLElement>('[data-value="bungee-outline"]')!.click();
            expect(sample.style.fontFamily).toBe(fontFamily('bungee-outline'));
            // A hollow font always prints outlines.
            expect(el('print-lettering-meta').textContent).toMatch(/ · outlines on$/);
            header.value = '';
            header.dispatchEvent(new Event('input'));
        });

        it("shows the font's name for review cards, which print no header", () => {
            chooseFormat('cards');
            expect(el('print-lettering-specimen').hidden).toBe(false);
            expect(el('print-lettering-sample').textContent).toBe(el('print-font-name').textContent);
        });

        it('follows the font picker when it is enabled or disabled another way', async () => {
            chooseFormat('checklist');
            const change = el<HTMLButtonElement>('print-change-font');
            expect(change.disabled).toBe(false);
            // E.g. the font list loading after the formats.
            el<HTMLButtonElement>('print-font').disabled = true;
            await vi.waitFor(() => expect(change.disabled).toBe(true));
            el<HTMLButtonElement>('print-font').disabled = false;
            await vi.waitFor(() => expect(change.disabled).toBe(false));
        });

        it('says whether the outlines print as Colour-in is toggled', () => {
            chooseFormat('fullpage');
            const meta = el('print-lettering-meta');
            const box = el<HTMLInputElement>('print-colour-in');
            expect(meta.textContent).toMatch(/ · outlines off$/);
            box.click();
            expect(box.checked).toBe(true);
            expect(meta.textContent).toMatch(/ · outlines on$/);
            box.click();
            expect(meta.textContent).toMatch(/ · outlines off$/);
        });

        it('opens the font picker with Change font', () => {
            chooseFormat('checklist');
            const change = el<HTMLButtonElement>('print-change-font');
            expect(change.textContent).toBe('Change font');
            expect(change.disabled).toBe(false);
            change.click();
            expect(el('print-font').getAttribute('aria-expanded')).toBe('true');
            expect(el('print-font-list').hidden).toBe(false);
            change.click();
            expect(el('print-font').getAttribute('aria-expanded')).toBe('true');
        });

        it('does not open the font picker while it is disabled, even before Change font follows it', () => {
            chooseFormat('checklist');
            const change = el<HTMLButtonElement>('print-change-font');
            // Change font follows the picker a microtask later; click in between.
            el<HTMLButtonElement>('print-font').disabled = true;
            expect(change.disabled).toBe(false);
            change.click();
            expect(el('print-font').getAttribute('aria-expanded')).not.toBe('true');
            expect(el('print-font-list').hidden).toBe(true);
        });
    });
});
