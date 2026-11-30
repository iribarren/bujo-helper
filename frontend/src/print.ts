// The "Print covers" tab: preview the covers in a folder, select some, pick
// a format (a cover sheet, review cards, book spines, ticket stubs, a full
// page, a checklist or polaroids), a paper, for a cover sheet, spines or
// polaroids a cover size, for a cover sheet a crop mode (a standard print
// shape the photos are cropped to) and a cut mode and, for a full page or a
// checklist, a header and, for those and review cards, the lettering font
// and Colour-in, and whether to end with a credits page for the
// images that have a credit, and export them to a PDF on that paper (see
// internal/sheet). The Pick covers | Preview switch shows, instead of the
// gallery, a live preview of the PDF of the selected covers (preview.ts).
// Format shows as picture tiles and Cover size as a segmented control, both
// over hidden selects that hold the value (radioGroup.ts mirrorSelect).

import {ChooseFolder, ExportPDF, ListCovers, OpenFile, PreviewPDF, PrintCropModes, PrintCutModes, PrintFormats, PrintPages, PrintPapers, PrintSizes, SavePrintPrefs} from '../wailsjs/go/main/App';
import {main, settings, sheet} from '../wailsjs/go/models';
import {fillShown, labelOptions, renderSharedFieldsets, syncFieldsets} from './fieldsets';
import {getLang, has, label, onLangChange, pluralKey, t, tn, type MessageKey} from './i18n';
import {emptyDoodle, icon, sketch} from './icons';
import {fontFamily, letteringFonts} from './lettering';
import {prefsSaver, restoreSelect} from './prefs';
import {initPreview} from './preview';
import {initRadioGroup, mirrorSelect} from './radioGroup';
import {showToast} from './toast';
import type {View} from './view';

export interface PrintDeps {
    // The download output folder; the print sheet shows it until the user
    // picks another folder.
    outputFolder: () => string;
    showError: (message: string) => void;
    hideError: () => void;
    // The media types, empty until they load, and the Download tab's media
    // type ID; review cards follow it until the user picks another here.
    mediaTypes: () => main.MediaTypeInfo[];
    mediaType: () => string;
    // The preview's debounce delay in milliseconds; preview.ts's default
    // when unset.
    previewDelay?: number;
    // The options remembered from the last run (GetSettings); the
    // defaults when unset.
    savedPrefs?: settings.PrintPrefs;
    // The list items shown at first (see applyView); every one when unset.
    view?: View;
    // Shows the Download tab (the empty gallery's Go to Download); the
    // button is hidden when unset.
    goToDownload?: () => void;
    // The saved printable style ("" for Classic, "cozy"); Go prints with
    // the saved one, so it only keys the preview. Classic when unset.
    printStyle?: () => string;
}

export interface PrintSheet {
    // Called whenever the tab is shown; reloads the folder.
    activate: () => void;
    // The folder shown: the one picked with Browse…, or the output folder.
    folder: () => string;
    // Shows dir from now on, as if picked with Browse…; the next activate
    // loads it.
    showFolder: (dir: string) => void;
    // Shows only the formats, sizes, crop modes, papers and cut modes the
    // view shows, keeping the chosen ones that are still shown, else the
    // remembered ones, else the shown default. Nothing is saved; the same
    // view again changes nothing. Cards for keeps every media type.
    applyView: (view: View) => void;
    // Renders the preview again, while it is shown, if the printable style
    // changed since it was drawn (call it when the settings are saved).
    refreshPreview: () => void;
}

interface Card {
    item: HTMLLIElement;
    check: HTMLInputElement;
}

function byId<T extends HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node) throw new Error(`missing #${id}`);
    return node as T;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function errorText(err: unknown): string {
    if (err instanceof Error) return err.message;
    return String(err);
}

function baseName(path: string): string {
    return path.split(/[\\/]/).pop() || path;
}

// REVIEW_CARDS is the ID of the review cards format, which asks what the
// cards are for to label their date field.
const REVIEW_CARDS = 'cards';

// headerExample is the header placeholder of a format that prints a header:
// the message "print.headerExample.<format ID>", or "print.headerExample".
function headerExample(formatId: string): string {
    const key = `print.headerExample.${formatId}`;
    return has(key) ? t(key) : t('print.headerExample');
}

// dateLabelOf is the translated date field label of review cards for a
// media type, e.g. "Read on".
function dateLabelOf(media: main.MediaTypeInfo): string {
    return label('date', media.id, media.dateLabel);
}

// pageCount is the number of pages covers need at perPage covers a page:
// the estimate shown until PrintPages counts them from the images.
export function pageCount(covers: number, perPage: number): number {
    return Math.ceil(covers / perPage);
}

// squarePerPageOf is how many square images fit on a page of paper in the
// size sizeId, for a format that gives them square cells (a cover sheet),
// or undefined for other formats.
function squarePerPageOf(
    paper: main.PrintPaperInfo | undefined,
    format: main.PrintFormatInfo | undefined,
    sizeId: string,
): number | undefined {
    if (!paper || !format) return undefined;
    return paper.squarePerPage?.[format.id]?.[sizeId];
}

// SelectionShape is what PrintPages found about the shapes of the selected
// images: whether every one is square, and how many images like them fit
// on a page at each size where every one gets a wide cell (see
// main.PrintPagesInfo.widePerPage).
export interface SelectionShape {
    allSquare: boolean;
    widePerPage?: Record<string, number> | null;
}

// activeCrop is the crop mode that applies to format: crop, unless it is
// None (the default) or the format does not crop; undefined until they load.
export function activeCrop(
    format: main.PrintFormatInfo | undefined,
    crop: main.PrintCropModeInfo | undefined,
): main.PrintCropModeInfo | undefined {
    return format?.usesCrop && crop && !crop.default ? crop : undefined;
}

// usesSizeOf is whether the cover size applies to format with crop: when
// the format uses one, unless the crop mode has a fixed size. True until
// the formats load.
export function usesSizeOf(format: main.PrintFormatInfo | undefined, crop: main.PrintCropModeInfo | undefined): boolean {
    return (format?.usesSize ?? true) && (activeCrop(format, crop)?.usesSize ?? true);
}

// usesCutOf is whether the cut mode applies to format with crop: when the
// format uses one, unless the crop mode draws a frame instead. True until
// the formats load.
export function usesCutOf(format: main.PrintFormatInfo | undefined, crop: main.PrintCropModeInfo | undefined): boolean {
    return (format?.usesCut ?? true) && (activeCrop(format, crop)?.usesCut ?? true);
}

// sizePerPageOf is how many of the selected images fit on a page of paper
// in the size sizeId, for the size labels: with a crop mode, how many
// photos of that shape; on a cover sheet, the square count when every
// image is square, the wide count when every image gets a wide cell at
// that size (landscape images, 4:5 portraits), and the 2:3 count otherwise
// or until PrintPages answers. It is undefined for a format or crop mode
// without sizes, or until the counts load.
export function sizePerPageOf(
    paper: main.PrintPaperInfo | undefined,
    format: main.PrintFormatInfo | undefined,
    sizeId: string,
    shape?: SelectionShape,
    crop?: main.PrintCropModeInfo,
): number | undefined {
    if (!paper || !format?.usesSize || !usesSizeOf(format, crop)) return undefined;
    if (activeCrop(format, crop)) return perPageOf(paper, format, sizeId, false, crop);
    const shaped = shape?.allSquare ? squarePerPageOf(paper, format, sizeId) : shape?.widePerPage?.[sizeId];
    return shaped ?? perPageOf(paper, format, sizeId);
}

// perPageOf is how many items of format fit on a page of paper, in the size
// sizeId when the format uses one, below a header when withHeader and the
// format prints one, and cropped to crop when the format crops (photos, for
// a photo strip), or undefined until they are known.
export function perPageOf(
    paper: main.PrintPaperInfo | undefined,
    format: main.PrintFormatInfo | undefined,
    sizeId = '',
    withHeader = false,
    crop?: main.PrintCropModeInfo,
): number | undefined {
    if (!paper || !format) return undefined;
    const cropped = activeCrop(format, crop);
    if (cropped) {
        // Counts by size ID; a crop mode without sizes has one, under ''.
        const counts: Record<string, number> | undefined = paper.cropPerPage?.[cropped.id];
        return counts?.[cropped.usesSize ? sizeId : ''];
    }
    if (withHeader && format.usesHeader) return paper.headerPerPage?.[format.id];
    // Counts by size ID; a format without sizes has one, under ''.
    const counts: Record<string, number> | undefined = paper.perPage?.[format.id];
    return counts?.[format.usesSize ? sizeId : ''];
}

// sizeLabel names a cover size, with how many fit on a page once it is known.
function sizeLabel(size: main.PrintSizeInfo, perPage?: number): string {
    const name = `${label('size', size.id, size.label)} · ${size.coverHeight} mm`;
    return perPage ? t('print.perPage', {label: name, n: perPage}) : name;
}

// sizeDetail is the second line of a cover size in the segmented control:
// its height in centimetres and, once known, how many fit on a page, e.g.
// "5 cm · 25/page"; undefined when neither is known.
export function sizeDetail(size: main.PrintSizeInfo, perPage?: number): string | undefined {
    if (!size.coverHeight) return perPage ? t('print.sizePerPage', {n: perPage}) : undefined;
    const height = new Intl.NumberFormat(getLang(), {maximumFractionDigits: 1}).format(size.coverHeight / 10);
    return perPage ? t('print.sizeDetail', {height, n: perPage}) : t('print.sizeHeight', {height});
}

// formatTip describes a format on its tile: "print.formatTip.<format ID>",
// or none for a format without one (the tile shows its name).
function formatTip(id: string): string | undefined {
    const key = `print.formatTip.${id}`;
    return has(key) ? t(key) : undefined;
}

// coversFormat is the cover sheet as PrintFormats describes it (see
// internal/sheet.Formats), the format offered when PrintFormats fails.
const coversFormat = main.PrintFormatInfo.createFrom({
    id: 'covers', label: 'Cover sheet', noun: 'cover',
    usesSize: true, usesCut: true, usesCrop: true, usesHeader: false, usesLettering: false,
    default: true,
});

export function initPrint(deps: PrintDeps): PrintSheet {
    const ui = {
        dir: byId<HTMLInputElement>('print-dir'),
        browse: byId<HTMLButtonElement>('print-browse'),
        refresh: byId<HTMLButtonElement>('print-refresh'),
        selectAll: byId<HTMLButtonElement>('select-all'),
        selectNone: byId<HTMLButtonElement>('select-none'),
        selection: byId<HTMLSpanElement>('selection'),
        gallery: byId<HTMLUListElement>('gallery'),
        empty: byId<HTMLParagraphElement>('gallery-empty'),
        status: byId<HTMLSpanElement>('export-status'),
        openPdf: byId<HTMLButtonElement>('open-pdf'),
        exportPdf: byId<HTMLButtonElement>('export-pdf'),
        format: byId<HTMLSelectElement>('print-format'),
        formatTiles: byId<HTMLDivElement>('print-format-tiles'),
        media: byId<HTMLSelectElement>('print-media'),
        mediaField: byId<HTMLLabelElement>('print-media-field'),
        size: byId<HTMLSelectElement>('print-size'),
        sizeOptions: byId<HTMLDivElement>('print-size-options'),
        sizeField: byId<HTMLElement>('print-size-field'),
        crop: byId<HTMLSelectElement>('print-crop'),
        cropField: byId<HTMLLabelElement>('print-crop-field'),
        options: byId<HTMLElement>('print-options'),
        view: byId<HTMLDivElement>('print-view'),
        pager: byId<HTMLDivElement>('print-pager'),
        preview: byId<HTMLDivElement>('print-preview'),
        sheet: byId<HTMLDivElement>('print-sheet'),
        hint: byId<HTMLParagraphElement>('print-hint'),
        emptyTitle: byId<HTMLParagraphElement>('gallery-empty-title'),
        emptyText: byId<HTMLParagraphElement>('gallery-empty-text'),
        goDownload: byId<HTMLButtonElement>('go-download'),
        emptyBrowse: byId<HTMLButtonElement>('empty-browse'),
        cropNote: byId<HTMLSpanElement>('print-crop-note'),
    };
    // Pick covers | Preview; the preview renders only while it is shown.
    const viewGroup = initRadioGroup(ui.view, () => showView());
    // Format as picture tiles: a sketch of each format and what it prints
    // in its tooltip. Picking one sets the select, whose change listener
    // below does the rest.
    const formatTiles = mirrorSelect(ui.format, ui.formatTiles, (option) => ({
        title: formatTip(option.value),
        icon: sketch(option.value),
    }), {radioClass: 'format-tile'});
    // How many covers of each size fit on a page, for the size control's
    // second line (see updateSizeLabels).
    const sizeCounts = new Map<string, number | undefined>();
    // Cover size as a segmented control: the size's name, then its height
    // and per-page count. No tooltip: the caption's info dot explains it.
    const sizeControl = mirrorSelect(ui.size, ui.sizeOptions, (option) => {
        const size = sizes.find((s) => s.id === option.value);
        if (!size) return {};
        return {label: label('size', size.id, size.label), detail: sizeDetail(size, sizeCounts.get(size.id)), title: ''};
    });
    ui.empty.prepend(emptyDoodle());
    const preview = initPreview({
        sheet: ui.sheet,
        prev: byId<HTMLButtonElement>('print-prev'),
        next: byId<HTMLButtonElement>('print-next'),
        pageLabel: byId<HTMLSpanElement>('print-preview-count'),
        message: byId<HTMLParagraphElement>('print-preview-message'),
    }, {delay: deps.previewDelay});
    // The remembered options; saving starts once they are restored.
    const saved = deps.savedPrefs ?? new settings.PrintPrefs();
    const saver = prefsSaver('Print covers', currentPrefs, SavePrintPrefs);
    // The list items shown, and the view as applied last.
    let view = deps.view;
    let viewKey = JSON.stringify(view ?? null);
    // Page (paper, cut mode, credits page) and Lettering (the header, font
    // and Colour-in), as in Make pages. The tab keeps its own font and
    // Colour-in while the user switches tabs.
    const shared = renderSharedFieldsets({
        prefix: 'print',
        container: ui.options,
        paperTitle: 'print.paperTitle',
        cutTitle: 'print.cutTitle',
        credits: {label: 'print.credits', title: 'print.creditsTitle'},
        text: {id: 'header', label: 'print.header', title: 'print.headerTitle'},
        hint: 'print.noHeader',
        view,
        onPaperChange: () => {
            updateSelection();
            saver.save();
        },
        // The font may change the credits page's length; both are printed.
        onLetteringChange: () => {
            updateLettering();
            updateSelection();
            saver.save();
        },
    });
    const paperGroup = shared.paper;
    const cutSelect = shared.cut;
    const headerInput = shared.text;
    const creditsBox = shared.credits!;

    // The Lettering card: the header (or the font's name) in the chosen
    // font, its style group and Colour-in, and Change font, which opens the
    // font picker; shown where the format prints lettering.
    const lettering = (() => {
        const specimen = el('div', 'lettering-specimen');
        specimen.id = 'print-lettering-specimen';
        const change = el('button', 'lettering-change', t('print.changeFont'));
        change.type = 'button';
        change.id = 'print-change-font';
        change.dataset.i18n = 'print.changeFont';
        change.addEventListener('click', () => {
            const button = shared.lettering.picker.button;
            // Change font follows the picker's disabled state a microtask
            // late (see below), so check the picker itself.
            if (button.disabled || button.getAttribute('aria-expanded') === 'true') return;
            button.click();
        });
        const sample = el('p', 'lettering-sample');
        sample.id = 'print-lettering-sample';
        const meta = el('p', 'lettering-meta muted');
        meta.id = 'print-lettering-meta';
        specimen.append(change, sample, meta);
        shared.letteringGroup.classList.add('lettering-card');
        shared.letteringGroup.querySelector(':scope > legend')!.after(specimen);
        // Change font is enabled with the picker, however the picker's state
        // changes (e.g. the font list loading after the formats).
        const picker = shared.lettering.picker.button;
        const follow = () => {
            change.disabled = picker.disabled;
        };
        new MutationObserver(follow).observe(picker, {attributes: true, attributeFilter: ['disabled']});
        follow();
        return {specimen, change, sample, meta};
    })();

    // The folder picked with Browse…; empty means "follow the output folder".
    let chosenDir = '';
    let covers: main.CoverView[] = [];
    const selected = new Set<string>();
    let cards = new Map<string, Card>();
    // Increases with every load, so a slow, older listing cannot overwrite
    // a newer one.
    let loadSeq = 0;
    let exporting = false;
    let lastPdf = '';
    // The lists below hold every item Go sends; the view picks those shown.
    // The cover size presets, from PrintSizes; empty until they load.
    let sizes: main.PrintSizeInfo[] = [];
    // The paper size presets, from PrintPapers; empty until they load.
    let papers: main.PrintPaperInfo[] = [];
    // The print formats, from PrintFormats; empty until they load.
    let formats: main.PrintFormatInfo[] = [];
    // The crop modes, from PrintCropModes; empty until they load.
    let crops: main.PrintCropModeInfo[] = [];
    // Whether the user picked what review cards are for in this tab; until
    // then it follows the Download tab's media type.
    let mediaChosen = false;
    // The remembered media type of review cards, until the media types
    // load and it is chosen (or dropped, when no longer offered).
    let savedMedia = saved.media ?? '';
    // The page count of the selection from PrintPages, for the request it
    // answers (key: paths and settings; pathsKey: paths only; shapeKey:
    // paths, format and paper, which set its wide counts); undefined until
    // it arrives. pagesKey is the latest request; pagesSeq increases with
    // every request, so a slow, older answer cannot overwrite a newer one.
    let exact: {key: string; pathsKey: string; shapeKey: string; info: main.PrintPagesInfo} | undefined;
    let pagesKey = '';
    let pagesSeq = 0;
    // The message of the empty gallery, and the last saved PDF's status
    // (shown while lastExport is set), to show them again in another language.
    let emptyKey: MessageKey = 'print.emptyFolder';
    let lastExport: {file: string; formatId: string; items: number; pages: number} | undefined;
    // Increases with every listing, so the preview renders again when the
    // images may have changed (Refresh).
    let listing = 0;

    function currentDir(): string {
        return chosenDir || deps.outputFolder();
    }

    // currentPrefs are the options to remember: ids, never labels. A list
    // that failed to load keeps the remembered choice.
    function currentPrefs(): settings.PrintPrefs {
        const lettering = shared.lettering.options();
        return settings.PrintPrefs.createFrom({
            format: ui.format.value || saved.format || '',
            media: mediaChosen ? ui.media.value : savedMedia,
            size: ui.size.value || saved.size || '',
            crop: ui.crop.value || saved.crop || '',
            paper: paperGroup.value || saved.paper || '',
            cut: cutSelect.value || saved.cut || '',
            credits: creditsBox.checked,
            header: headerInput.value.trim(),
            font: lettering.font || saved.font || '',
            colourIn: lettering.colourIn,
        });
    }

    // restorePrefs shows the remembered options once the lists have loaded;
    // an id no longer offered keeps the default.
    function restorePrefs() {
        restoreSelect(ui.format, saved.format);
        restoreSelect(ui.size, saved.size);
        restoreSelect(ui.crop, saved.crop);
        shared.restore({
            paper: saved.paper,
            cut: saved.cut,
            credits: saved.credits,
            text: saved.header,
            font: saved.font,
            colourIn: saved.colourIn,
        });
        syncMedia();
    }

    function currentFormat(): main.PrintFormatInfo | undefined {
        return formats.find((f) => f.id === ui.format.value);
    }

    function currentMedia(): main.MediaTypeInfo | undefined {
        return deps.mediaTypes().find((t) => t.id === ui.media.value);
    }

    function currentSize(): main.PrintSizeInfo | undefined {
        return sizes.find((s) => s.id === ui.size.value);
    }

    function currentPaper(): main.PrintPaperInfo | undefined {
        return papers.find((p) => p.id === paperGroup.value);
    }

    function currentCrop(): main.PrintCropModeInfo | undefined {
        return crops.find((c) => c.id === ui.crop.value);
    }

    // currentLayout is the chosen format, paper and, when they apply, crop
    // mode and size, with how many items fit on a page, or undefined until
    // they have loaded.
    function currentLayout() {
        const format = currentFormat();
        const paper = currentPaper();
        if (!format || !paper) return undefined;
        const crop = activeCrop(format, currentCrop());
        const usesSize = usesSizeOf(format, crop);
        const size = usesSize ? currentSize() : undefined;
        if (usesSize && !size) return undefined;
        // A header may leave room for fewer items (checklist rows).
        const withHeader = format.usesHeader && headerInput.value.trim() !== '';
        const perPage = perPageOf(paper, format, size?.id, withHeader, crop);
        if (!perPage) return undefined;
        return {format, paper, size, crop, perPage};
    }

    // selectedPaths are the selected covers, in grid order.
    function selectedPaths(): string[] {
        return covers.filter((c) => selected.has(c.path)).map((c) => c.path);
    }

    type Layout = NonNullable<ReturnType<typeof currentLayout>>;

    // printOptions are the print settings of layout.
    function printOptions(layout: Layout): sheet.Options {
        const media = currentMedia();
        return sheet.Options.createFrom({
            format: layout.format.id,
            size: layout.size?.id ?? '',
            paper: layout.paper.id,
            crop: layout.crop?.id ?? '',
            // The cut mode never changes the page count.
            cut: usesCutOf(layout.format, layout.crop) ? cutSelect.value : '',
            // Translated here: Go prints the label as given.
            dateLabel: layout.format.id === REVIEW_CARDS && media ? dateLabelOf(media) : '',
            header: layout.format.usesHeader ? headerInput.value.trim() : '',
            // The default output for formats without lettering.
            font: layout.format.usesLettering ? shared.lettering.options().font : '',
            colourIn: layout.format.usesLettering ? shared.lettering.options().colourIn : false,
            credits: creditsBox.checked,
        });
    }

    // requestKey identifies a page count request: what changes the count.
    function requestKey(paths: string[], opts: sheet.Options): string {
        // The font joins a Fonts section to a credits page.
        return JSON.stringify([paths, opts.format, opts.size, opts.paper, opts.crop, opts.header, opts.font, opts.credits]);
    }

    // pagesOf is the page count of paths with layout: exact once PrintPages
    // has answered for them, the estimate until then.
    function pagesOf(paths: string[], layout: Layout): number {
        const key = requestKey(paths, printOptions(layout));
        return exact?.key === key && exact.info.pages > 0 ? exact.info.pages : pageCount(paths.length, layout.perPage);
    }

    // shapeKey identifies what the wide counts of PrintPages depend on.
    function shapeKey(paths: string[], format: string, paper: string, crop: string): string {
        return JSON.stringify([paths, format, paper, crop]);
    }

    // selectionShape is what PrintPages found about the shapes of the
    // selected images, or undefined until it answers for them; its wide
    // counts only for the chosen format and paper.
    function selectionShape(): SelectionShape | undefined {
        const paths = selectedPaths();
        if (exact?.pathsKey !== JSON.stringify(paths)) return undefined;
        const crop = activeCrop(currentFormat(), currentCrop())?.id ?? '';
        const sameShape = exact.shapeKey === shapeKey(paths, ui.format.value, paperGroup.value, crop);
        return {allSquare: exact.info.allSquare, widePerPage: sameShape ? exact.info.widePerPage : undefined};
    }

    // countPages asks PrintPages for the exact page count of paths with
    // layout, unless that is the latest request already; the answer
    // updates the toolbar and the size labels. On failure the estimate
    // stays until the next request.
    async function countPages(paths: string[], layout: Layout) {
        const opts = printOptions(layout);
        const key = requestKey(paths, opts);
        if (key === pagesKey) return;
        pagesKey = key;
        const seq = ++pagesSeq;
        try {
            const info = await PrintPages(paths, opts);
            if (seq !== pagesSeq) return;
            exact = {key, pathsKey: JSON.stringify(paths), shapeKey: shapeKey(paths, opts.format, opts.paper, opts.crop), info};
            updateSelection();
        } catch (err) {
            if (seq !== pagesSeq) return;
            // Forget the key so the same request can be retried.
            pagesKey = '';
            console.warn(`Could not count pages: ${errorText(err)}`);
        }
    }

    // updateSelection shows the selection, its page count and the size
    // labels, which follow the selected images' shapes, and asks for the
    // exact count.
    function updateSelection() {
        updateSizeLabels();
        const n = selected.size;
        const layout = currentLayout();
        const paths = selectedPaths();
        ui.selection.textContent = layout
            ? t('print.selection', {selected: tn('print.selected', n), pages: tn('print.pages', pagesOf(paths, layout))})
            : tn('print.selected', n);
        if (layout) countPages(paths, layout);
        ui.exportPdf.disabled = n === 0 || exporting || !layout;
        ui.selectAll.disabled = covers.length === 0 || n === covers.length;
        ui.selectNone.disabled = n === 0;
        updatePreview();
    }

    function previewing(): boolean {
        return viewGroup.value === 'preview';
    }

    // showView shows the gallery and its hint (or the empty message) or
    // the preview.
    function showView() {
        const on = previewing();
        ui.gallery.hidden = on || covers.length === 0;
        ui.hint.hidden = ui.gallery.hidden;
        ui.empty.hidden = on || covers.length > 0;
        ui.preview.hidden = !on;
        ui.pager.hidden = !on;
        if (on) updatePreview();
        else preview.cancel();
    }

    // updatePreview previews the selected covers with the current options,
    // while the preview is shown: the PDF Export PDF would save.
    function updatePreview() {
        if (!previewing()) return;
        const paths = selectedPaths();
        if (paths.length === 0) {
            preview.showMessage('preview.noSelection');
            return;
        }
        const layout = currentLayout();
        if (!layout) return;
        // The page keeps the paper's shape while the PDF renders.
        ui.sheet.style.setProperty('--page-ratio', String(layout.paper.width / layout.paper.height));
        const opts = printOptions(layout);
        // Go prints stub, card and credits labels in the UI language, in
        // the saved printable style.
        const key = JSON.stringify([paths, opts, listing, getLang(), deps.printStyle?.() ?? '']);
        preview.schedule({key, render: () => PreviewPDF(paths, opts)});
    }

    function setSelected(path: string, on: boolean) {
        if (on) selected.add(path);
        else selected.delete(path);
        const card = cards.get(path);
        if (card) {
            card.check.checked = on;
            card.item.classList.toggle('selected', on);
        }
    }

    function renderCard(cover: main.CoverView): Card {
        const item = el('li', 'card');
        const label = el('label', 'card-label');
        label.title = `${cover.name}\n${cover.width} × ${cover.height} px`;

        const check = el('input', 'card-check');
        check.type = 'checkbox';
        check.checked = selected.has(cover.path);
        item.classList.toggle('selected', check.checked);
        check.addEventListener('change', () => {
            setSelected(cover.path, check.checked);
            updateSelection();
        });
        // Space toggles a checkbox natively; Enter does too here.
        check.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                check.click();
            }
        });

        const frame = el('span', 'card-thumb');
        const img = el('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = '';
        img.src = cover.thumbUrl;
        // The round tick sticker: rose and ticked once the cover is picked
        // (style.css, .card.selected); the checkbox carries the state.
        const tick = el('span', 'card-tick');
        tick.setAttribute('aria-hidden', 'true');
        tick.append(icon('check', 14));
        frame.append(img, tick);

        label.append(check, frame, el('span', 'card-name', cover.name));
        item.append(label);
        return {item, check};
    }

    function render() {
        // The images may have changed: count the pages and preview again.
        pagesKey = '';
        listing++;
        cards = new Map();
        ui.gallery.replaceChildren(...covers.map((cover) => {
            const card = renderCard(cover);
            cards.set(cover.path, card);
            return card.item;
        }));
        ui.gallery.hidden = previewing() || covers.length === 0;
        ui.hint.hidden = ui.gallery.hidden;
        ui.empty.hidden = previewing() || covers.length > 0;
        updateSelection();
    }

    // renderEmpty fills the empty gallery: for an empty folder, "No covers
    // here yet", what to do and Go to Download; for a listing that failed
    // (the banner says why), "No images to show". Choose folder shows in
    // both.
    function renderEmpty() {
        const folder = emptyKey === 'print.emptyFolder';
        ui.emptyTitle.textContent = t(emptyKey);
        ui.emptyText.textContent = folder ? t('print.emptyFolderText') : '';
        ui.emptyText.hidden = !folder;
        ui.goDownload.hidden = !folder || !deps.goToDownload;
    }

    function showEmpty(key: MessageKey) {
        covers = [];
        selected.clear();
        render();
        emptyKey = key;
        renderEmpty();
    }

    async function load() {
        const dir = currentDir();
        ui.dir.value = dir;
        ui.dir.title = dir;
        const seq = ++loadSeq;
        ui.gallery.setAttribute('aria-busy', 'true');
        try {
            const list = await ListCovers(dir);
            if (seq !== loadSeq) return;
            covers = list ?? [];
            // Keep the selection of covers that are still there.
            const present = new Set(covers.map((c) => c.path));
            for (const path of [...selected]) {
                if (!present.has(path)) selected.delete(path);
            }
            render();
            emptyKey = 'print.emptyFolder';
            renderEmpty();
        } catch (err) {
            if (seq !== loadSeq) return;
            showEmpty('print.emptyError');
            deps.showError(t('print.errList', {error: errorText(err)}));
        } finally {
            if (seq === loadSeq) ui.gallery.removeAttribute('aria-busy');
        }
    }

    async function browse() {
        try {
            const dir = await ChooseFolder(currentDir());
            if (!dir) return; // dialog cancelled
            chosenDir = dir;
            deps.hideError();
            await load();
        } catch (err) {
            deps.showError(errorText(err));
        }
    }

    function selectAll(on: boolean) {
        for (const cover of covers) setSelected(cover.path, on);
        updateSelection();
    }

    async function exportPdf() {
        // Export in grid order, not in the order covers were clicked.
        const paths = selectedPaths();
        const layout = currentLayout();
        if (paths.length === 0 || exporting || !layout) return;
        deps.hideError();
        const previous = {
            text: ui.status.textContent ?? '',
            title: ui.status.title,
            open: !ui.openPdf.hidden,
            export: lastExport,
        };
        exporting = true;
        updateSelection();
        lastExport = undefined;
        ui.status.textContent = t('print.exporting');
        ui.status.title = '';
        ui.openPdf.hidden = true;
        try {
            const saved = await ExportPDF(paths, currentDir(), printOptions(layout));
            if (saved === '') {
                // Dialog cancelled: leave the last result as it was.
                lastExport = previous.export;
                ui.status.textContent = previous.text;
                ui.status.title = previous.title;
                ui.openPdf.hidden = !previous.open;
                renderExportStatus();
                return;
            }
            lastPdf = saved;
            lastExport = {
                file: baseName(saved),
                formatId: layout.format.id,
                items: paths.length,
                pages: pagesOf(paths, layout),
            };
            renderExportStatus();
            ui.status.title = saved;
            ui.openPdf.hidden = false;
            showToast({
                message: t('toast.pdfSaved'),
                detail: t('toast.pdfDetail', exportParts(lastExport)),
                tone: 'ok',
                // This PDF, even once another one is saved.
                actions: [{label: t('print.openPdf'), run: () => openPdfAt(saved)}],
            });
        } catch (err) {
            ui.status.textContent = '';
            ui.status.title = '';
            deps.showError(t('print.errExport', {error: errorText(err)}));
        } finally {
            exporting = false;
            updateSelection();
        }
    }

    // exportParts are the words of a saved PDF's status and toast: its
    // file name, e.g. "9 covers" and "1 page".
    function exportParts(saved: NonNullable<typeof lastExport>) {
        return {
            file: saved.file,
            items: tn(pluralKey('noun', saved.formatId, 'noun.item'), saved.items),
            pages: tn('print.pages', saved.pages),
        };
    }

    // renderExportStatus shows the last saved PDF, e.g. "Saved x.pdf: 9
    // covers on 1 page", in the current language.
    function renderExportStatus() {
        if (!lastExport) return;
        ui.status.textContent = t('print.saved', exportParts(lastExport));
    }

    // updateSizeLabels shows how many covers, spines, polaroids or cropped
    // photos of each size fit on the paper, in the chosen format: on a
    // cover sheet, how many square covers when every selected image is
    // square, and how many like the selection when every one gets a wide
    // cell (see sizePerPageOf).
    function updateSizeLabels() {
        const paper = currentPaper();
        const format = currentFormat();
        const shape = selectionShape();
        const crop = currentCrop();
        for (const option of Array.from(ui.size.options)) {
            const size = sizes.find((s) => s.id === option.value);
            if (!size) continue;
            const perPage = sizePerPageOf(paper, format, size.id, shape, crop);
            sizeCounts.set(size.id, perPage);
            option.textContent = sizeLabel(size, perPage);
        }
        sizeControl.sync();
    }

    // updateLettering shows the Lettering card where the format prints
    // lettering: the header (its example while empty) or, for a format
    // without one, the font's name, in the chosen font; then the font's
    // style group and whether it prints outlines.
    function updateLettering() {
        const format = currentFormat();
        const picker = shared.lettering.picker;
        lettering.specimen.hidden = !(format?.usesLettering ?? false);
        const font = picker.current();
        const name = font ? label('font', font.id, font.label) : '';
        lettering.sample.textContent = format?.usesHeader ? headerInput.value.trim() || headerExample(format.id) : name;
        lettering.sample.style.fontFamily = font ? fontFamily(font.id) : '';
        const outlines = t(shared.lettering.colourIn.checked ? 'print.outlinesOn' : 'print.outlinesOff');
        lettering.meta.textContent = [font ? label('fontGroup', font.group, font.group) : '', outlines].filter(Boolean).join(' · ');
    }

    // updateFormat shows the controls that apply to the chosen format and
    // crop mode: the cover size for a cover sheet, spines or polaroids
    // (hidden for a crop mode with a fixed size), the crop mode for a cover
    // sheet, the cut mode for a cover sheet unless the crop mode draws a
    // frame, what the cards are for for review cards, the header for a full
    // page or a checklist (a hint otherwise), the font and Colour-in for
    // those and review cards; and the option groups that have a field shown.
    function updateFormat() {
        const format = currentFormat();
        const crop = currentCrop();
        const formatUsesSize = format?.usesSize ?? true;
        ui.size.disabled = !formatUsesSize;
        ui.sizeField.classList.toggle('disabled', !formatUsesSize);
        ui.sizeField.hidden = formatUsesSize && !usesSizeOf(format, crop);
        ui.cropField.hidden = !(format?.usesCrop ?? true);
        shared.cutField.hidden = !usesCutOf(format, crop);
        ui.mediaField.hidden = ui.format.value !== REVIEW_CARDS;
        // Lettering shows the header, or a hint that the format prints none,
        // and the font and Colour-in for the formats that print lettering.
        shared.showText(format?.usesHeader ?? false);
        shared.showLettering(format?.usesLettering ?? false);
        headerInput.placeholder = headerExample(ui.format.value);
        // Only a crop mode cuts the covers to one shape.
        ui.cropNote.hidden = !activeCrop(format, crop);
        formatTiles.sync();
        updateLettering();
        syncFieldsets(ui.options);
        updateSelection();
    }

    // syncMedia fills the Cards for choices from the media types and, until
    // the user picks one here, selects the Download tab's media type.
    function syncMedia() {
        const types = deps.mediaTypes();
        if (ui.media.options.length !== types.length) {
            const kept = ui.media.value;
            ui.media.replaceChildren(...types.map((type) => {
                const option = el('option');
                option.value = type.id;
                return option;
            }));
            if (mediaChosen) ui.media.value = kept;
        }
        // The remembered media type, once the media types have loaded.
        if (savedMedia && types.length > 0) {
            if (!mediaChosen && types.some((type) => type.id === savedMedia)) {
                mediaChosen = true;
                ui.media.value = savedMedia;
            }
            savedMedia = '';
        }
        labelMedia();
        if (!mediaChosen) ui.media.value = deps.mediaType();
    }

    // labelMedia names the Cards for choices, with their date field.
    function labelMedia() {
        for (const option of Array.from(ui.media.options)) {
            const type = deps.mediaTypes().find((m) => m.id === option.value);
            if (!type) continue;
            option.textContent = label('media', type.id, type.label);
            option.title = t('print.dateField', {label: dateLabelOf(type)});
        }
    }

    // labelViews names the Gallery | Preview switch in the current language.
    function labelViews() {
        ui.view.setAttribute('aria-label', t('print.view'));
        viewGroup.replaceOptions([
            {value: 'gallery', label: t('print.viewGallery')},
            {value: 'preview', label: t('print.viewPreview')},
        ]);
    }

    // showLists fills format, size and crop mode with the items the view
    // shows, selecting the first of each wanted id that is shown, else the
    // shown default.
    function showLists(wanted: {format?: string; size?: string; crop?: string}[]) {
        fillShown(ui.format, 'format', formats, view, wanted.map((w) => w.format));
        fillShown(ui.size, 'size', sizes, view, wanted.map((w) => w.size), (size) => sizeLabel(size));
        fillShown(ui.crop, 'crop', crops, view, wanted.map((w) => w.crop));
    }

    // applyView shows the lists as view says (see PrintSheet.applyView).
    function applyView(next: View) {
        const key = JSON.stringify(next ?? null);
        if (key === viewKey) return;
        view = next;
        viewKey = key;
        const current = {format: ui.format.value, size: ui.size.value, crop: ui.crop.value};
        showLists([current, saved]);
        shared.setView(view, {paper: saved.paper, cut: saved.cut});
        syncMedia();
        updateFormat();
    }

    // relabel shows the tab's dynamic text in the current language, keeping
    // the selections and the header.
    function relabel() {
        labelViews();
        preview.relabel();
        labelOptions(ui.format, 'format', formats);
        formatTiles.sync();
        shared.relabel();
        labelOptions(ui.crop, 'crop', crops);
        labelMedia();
        headerInput.placeholder = headerExample(ui.format.value);
        updateLettering();
        renderEmpty();
        if (exporting) ui.status.textContent = t('print.exporting');
        else renderExportStatus();
        updateSelection();
    }

    async function loadPresets() {
        const [formatList, sizeList, paperList, cutList, cropList, fontList] = await Promise.allSettled(
            [PrintFormats(), PrintSizes(), PrintPapers(), PrintCutModes(), PrintCropModes(), letteringFonts()]);
        if (formatList.status === 'fulfilled') {
            formats = formatList.value ?? [];
        } else {
            // The plain cover sheet can still be printed.
            formats = [coversFormat];
            deps.showError(t('print.errFormats', {error: errorText(formatList.reason)}));
        }
        if (sizeList.status === 'fulfilled') {
            sizes = sizeList.value ?? [];
        } else {
            deps.showError(t('print.errSizes', {error: errorText(sizeList.reason)}));
        }
        if (paperList.status === 'fulfilled') {
            papers = paperList.value ?? [];
            shared.setPapers(papers);
        } else {
            deps.showError(t('print.errPapers', {error: errorText(paperList.reason)}));
        }
        if (cutList.status === 'fulfilled') {
            shared.setCuts(cutList.value ?? []);
        } else {
            deps.showError(t('print.errCuts', {error: errorText(cutList.reason)}));
        }
        if (cropList.status === 'fulfilled') {
            crops = cropList.value ?? [];
        } else {
            deps.showError(t('print.errCrops', {error: errorText(cropList.reason)}));
        }
        if (fontList.status === 'fulfilled') {
            shared.lettering.setFonts(fontList.value);
        } else {
            deps.showError(t('lettering.errFonts', {error: errorText(fontList.reason)}));
        }
        // The shown defaults first; then the remembered options, if shown.
        showLists([]);
        restorePrefs();
        updateFormat();
        saver.start();
    }

    async function openPdfAt(path: string) {
        try {
            await OpenFile(path);
        } catch (err) {
            deps.showError(errorText(err));
        }
    }

    ui.browse.addEventListener('click', browse);
    ui.emptyBrowse.addEventListener('click', browse);
    ui.goDownload.addEventListener('click', () => deps.goToDownload?.());
    ui.refresh.addEventListener('click', () => {
        deps.hideError();
        load();
    });
    ui.selectAll.addEventListener('click', () => selectAll(true));
    ui.selectNone.addEventListener('click', () => selectAll(false));
    ui.exportPdf.addEventListener('click', exportPdf);
    ui.openPdf.addEventListener('click', () => openPdfAt(lastPdf));
    ui.format.addEventListener('change', () => {
        syncMedia();
        updateFormat();
        saver.save();
    });
    ui.media.addEventListener('change', () => {
        mediaChosen = true;
        // The cards' date label is printed.
        updatePreview();
        saver.save();
    });
    // The cut mode never changes the count, only the preview.
    cutSelect.addEventListener('change', () => {
        updatePreview();
        saver.save();
    });
    ui.size.addEventListener('change', () => {
        updateSelection();
        saver.save();
    });
    // A crop mode shows or hides the size and cut mode, and sets the count.
    ui.crop.addEventListener('change', () => {
        updateFormat();
        saver.save();
    });
    // A header may change the page count; it is remembered once edited
    // (change), not on every keystroke.
    headerInput.addEventListener('input', () => {
        updateLettering();
        updateSelection();
    });
    headerInput.addEventListener('change', saver.save);
    // Credits pages follow the images when a selected image has a credit.
    creditsBox.addEventListener('change', () => {
        updateSelection();
        saver.save();
    });
    onLangChange(relabel);
    labelViews();
    renderEmpty();
    updateSelection();
    loadPresets();

    return {
        activate: () => {
            syncMedia();
            load();
        },
        folder: currentDir,
        showFolder: (dir) => {
            chosenDir = dir;
        },
        applyView,
        // The key holds the style: the same one again draws nothing new.
        refreshPreview: updatePreview,
    };
}
