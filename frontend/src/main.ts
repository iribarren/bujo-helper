import './style.css';

import {
    Cancel,
    ChooseFolder,
    DefaultOutputDir,
    FirstRun,
    GetSettings,
    HasBuiltInBGGToken,
    ImportCSV,
    ImportCSVPath,
    MarkTourSeen,
    MediaTypes,
    OpenFolder,
    RetryItem,
    SaveSampleCSV,
    Start,
} from '../wailsjs/go/main/App';
import {main, settings} from '../wailsjs/go/models';
import {EventsOn, OnFileDrop} from '../wailsjs/runtime/runtime';
import {applyDom, has, label, onLangChange, t, tn, type MessageKey} from './i18n';
import {icon, isIconName} from './icons';
import {useLanguage} from './language';
import {initPages, type PagesTab} from './pages';
import {initPrint, type PrintSheet} from './print';
import {initRadioGroup} from './radioGroup';
import {initBGGLogo, initSettings, type SettingsDialog} from './settings';
import {initTabs} from './tabs';
import {applyTheme} from './theme';
import {bindSaveShortcut} from './shortcuts';
import {showToast} from './toast';
import {addInfoDots, initTooltips} from './tooltip';
import {initTour} from './tour';
import {chooseShown, hiddenSections, visibleItems, type View} from './view';

// Payload of the "job:item" event (Go: ItemEvent).
interface ItemEvent {
    index: number;
    title: string;
    creator: string;
    status: 'ok' | 'failed' | 'cancelled';
    path: string;
    source: string;
    matched: string;
    // Why the item failed or was cancelled, for the UI to translate:
    // "not_found", "cancelled", "empty_title", "no_providers", or "" when
    // only the English error says.
    code: '' | 'not_found' | 'cancelled' | 'empty_title' | 'no_providers';
    error: string;
    // The saved cover's thumbnail (Go: gallery.URL) for an ok item.
    thumbUrl?: string;
}

// Payload of the "job:done" event (Go: DoneEvent).
interface DoneEvent {
    ok: number;
    failed: number;
    cancelled: number;
    error?: string;
}

// Payload of the "job:retry-done" event (Go: RetryDoneEvent): the row's new
// status, "" when the search could not run (error says why).
interface RetryDoneEvent {
    index: number;
    status: string;
    error?: string;
}

// Payload of the "ratelimit:wait" event (Go: RateLimitEvent).
interface RateLimitEvent {
    host: string;
    seconds: number;
}

// The tip shown above the list for media types whose best source needs a
// key, while none is saved: its sentence (a message key, with {settings}
// where the Settings button goes) and whether the key is saved.
interface KeyTip {
    text: MessageKey;
    saved(): boolean;
}

const TMDB_TIP: KeyTip = {
    text: 'tip.tmdb',
    saved: () => settingsDialog?.hasTMDBKey() ?? false,
};

const KEY_TIPS: Record<string, KeyTip> = {
    movies: TMDB_TIP,
    tv: TMDB_TIP,
    games: {
        text: 'tip.igdb',
        saved: () => settingsDialog?.hasIGDBCredentials() ?? false,
    },
    nature: {
        text: 'tip.bhl',
        saved: () => settingsDialog?.hasBHLKey() ?? false,
    },
    // A token built into the app works as well as a saved one.
    boardgames: {
        text: 'tip.bgg',
        saved: () => builtInBGGToken || (settingsDialog?.hasBGGToken() ?? false),
    },
};

// The sticker class of a result row, by item status.
const STICKERS: Record<string, string> = {
    pending: 'sticker-busy',
    ok: 'sticker-ok',
    failed: 'sticker-failed',
    cancelled: 'sticker-stopped',
};

function byId<T extends HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node) throw new Error(`missing #${id}`);
    return node as T;
}

// drawIcons puts the icon each data-icon attribute under root names first in
// its element (the header buttons, the tabs), and a data-icon-end one last
// (an arrow after a label), so the markup carries no SVG paths; an element
// keeps the icon it has.
function drawIcons(root: ParentNode) {
    for (const node of Array.from(root.querySelectorAll<HTMLElement>('[data-icon], [data-icon-end]'))) {
        if (node.querySelector(':scope > .icon')) continue;
        const {icon: first, iconEnd: last} = node.dataset;
        if (isIconName(first)) node.prepend(icon(first));
        if (isIconName(last)) node.append(icon(last));
    }
}

drawIcons(document);
// The custom tooltip of every title, data-tooltip and data-shortcut, and the
// info dots of the markup's data-info captions (the tabs add their own).
addInfoDots(document);
initTooltips(document);

const ui = {
    // The media type radio group; the user's choice calls updateMediaType.
    mediaType: initRadioGroup(byId<HTMLDivElement>('media-type'), () => updateMediaType(), {radioClass: 'chip'}),
    settingsOpen: byId<HTMLButtonElement>('settings-open'),
    keyTip: byId<HTMLParagraphElement>('key-tip'),
    keyTipSettings: byId<HTMLButtonElement>('key-tip-settings'),
    rateLimit: byId<HTMLParagraphElement>('rate-limit'),
    banner: byId<HTMLDivElement>('banner'),
    bannerText: byId<HTMLSpanElement>('banner-text'),
    bannerClose: byId<HTMLButtonElement>('banner-close'),
    importBtn: byId<HTMLButtonElement>('import'),
    tryExample: byId<HTMLButtonElement>('try-example'),
    sampleCsv: byId<HTMLButtonElement>('sample-csv'),
    sampleStatus: byId<HTMLSpanElement>('sample-status'),
    count: byId<HTMLSpanElement>('count'),
    listFormat: byId<HTMLSpanElement>('list-format'),
    items: byId<HTMLTextAreaElement>('items'),
    outputDir: byId<HTMLInputElement>('output-dir'),
    browse: byId<HTMLButtonElement>('browse'),
    country: byId<HTMLInputElement>('country'),
    start: byId<HTMLButtonElement>('start'),
    startLabel: byId<HTMLSpanElement>('start-label'),
    cancel: byId<HTMLButtonElement>('cancel'),
    progressBar: byId<HTMLDivElement>('progress-bar'),
    // The progressbar role holder around the bar.
    progress: byId<HTMLDivElement>('progress-bar').parentElement as HTMLDivElement,
    progressText: byId<HTMLSpanElement>('progress-text'),
    results: byId<HTMLUListElement>('results'),
    resultsEmpty: byId<HTMLParagraphElement>('results-empty'),
    // The results footer: Stop, the summary and the folder actions.
    footer: byId<HTMLUListElement>('results').parentElement!.querySelector<HTMLElement>('.footer')!,
    summary: byId<HTMLSpanElement>('summary'),
    openFolder: byId<HTMLButtonElement>('open-folder'),
    printThese: byId<HTMLButtonElement>('print-these'),
    sources: byId<HTMLParagraphElement>('sources'),
    bggLogo: byId<HTMLAnchorElement>('bgg-logo-download'),
};

let mediaTypes: main.MediaTypeInfo[] = [];
// The Settings dialog and the print sheet, set up once the language is known
// (like the Make pages tab).
let settingsDialog: SettingsDialog | undefined;
let printSheet: PrintSheet | undefined;
let pagesTab: PagesTab | undefined;
// savedPrintStyle is the saved printable style ("" for Classic, "cozy"):
// the one read at startup, then the one Settings loads or saves. It keys
// the Print covers and Make pages previews; Go prints with it.
let savedPrintStyle = '';
const printStyle = () => savedPrintStyle;
// The sections and list items the user shows (Settings); every one until
// the settings are read.
let view: View;
// Whether this build has a BoardGameGeek token built in, asked once at
// startup; false until Go answers.
let builtInBGGToken = false;
let running = false;
let total = 0;
let finished = 0;
// The folder of the current or last job, for "Open folder", and its media
// type and country, for Try again.
let jobFolder = '';
let jobMediaType = '';
let jobCountry = '';
// The row Try again searches for, null while none; its result before, to
// put back if the search gives none; whether the new result arrived.
let retrying: number | null = null;
let retryBefore: ItemEvent | undefined;
let retryAnswered = false;
let rows = new Map<number, HTMLLIElement>();
// The result of each finished row, to show it again in another language.
let results = new Map<number, ItemEvent>();
// The summary of the last job, to show it again in another language.
let lastDone: DoneEvent | null = null;

// Events can arrive before Start's promise resolves and the rows exist;
// they are held here and applied once the rows are rendered.
let awaitingStart = false;
let earlyItems: ItemEvent[] = [];
let earlyDone: DoneEvent | null = null;

// The countdown timer of the rate-limit status line, if one is shown.
let rateLimitTimer: number | undefined;

// --- helpers ---------------------------------------------------------------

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

function showError(message: string) {
    ui.bannerText.textContent = message;
    ui.banner.hidden = false;
}

function hideError() {
    ui.banner.hidden = true;
}

function baseName(path: string): string {
    return path.split(/[\\/]/).pop() || path;
}

// countItems mirrors batch.ParseLines: one item per non-blank line that does
// not start with '#' and has a non-empty title (the part before the last comma).
function countItems(text: string): number {
    let n = 0;
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (line === '' || line.startsWith('#')) continue;
        const comma = line.lastIndexOf(',');
        const title = comma >= 0 ? line.slice(0, comma).trim() : line;
        if (title !== '') n++;
    }
    return n;
}

// --- rendering -------------------------------------------------------------

function updateCount() {
    const n = countItems(ui.items.value);
    ui.count.textContent = tn('download.items', n);
    // "Download 3 covers", or "Download covers" for an empty list.
    ui.startLabel.textContent = n > 0 ? tn('download.startN', n) : t('download.start');
}

function currentMediaType(): main.MediaTypeInfo | undefined {
    return mediaTypes.find((type) => type.id === ui.mediaType.value);
}

// creatorLabel is the creator column of the selected media type, e.g.
// "Author" or "Year".
function creatorLabel(): string {
    const type = currentMediaType();
    return type ? label('creator', type.id, type.creatorLabel || t('download.creator')) : t('download.creator');
}

// hasCreator reports whether the selected media type has a creator column;
// nature items are a name alone. A missing or blank label means none.
function hasCreator(): boolean {
    const type = currentMediaType();
    return !type || (type.creatorLabel ?? '').trim() !== '';
}

// updateFormat says how to write a line under the list, e.g. "One per
// line: Title, Author", the format in bold.
function updateFormat() {
    const format = hasCreator() ? t('download.formatCreator', {creator: creatorLabel()}) : t('download.formatName');
    const [before, after = ''] = t('download.formatHint').split('{format}');
    ui.listFormat.replaceChildren(before, el('strong', '', format), after);
}

// samples are the selected media type's sample lines from Go (catalog
// samples), for Try an example and the placeholder's example.
function samples(): string[] {
    return currentMediaType()?.samples ?? [];
}

// mediaNoun is the selected media type in a sentence, e.g. "books" or
// "TV series" (an acronym keeps its capitals).
function mediaNoun(type: main.MediaTypeInfo): string {
    const name = label('media', type.id, type.label);
    return /^\p{Lu}\p{Ll}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
}

function updatePlaceholder() {
    const example = samples()[0];
    if (!hasCreator()) {
        ui.items.placeholder = example
            ? t('download.placeholderNameExample', {example})
            : t('download.placeholderName');
        return;
    }
    const creator = creatorLabel();
    ui.items.placeholder = example
        ? t('download.placeholderExample', {creator, example})
        : t('download.placeholder', {creator});
}

// updateKeyTip suggests a key while a media type whose best source needs
// one is selected and none is saved: TMDB for movies and TV series, IGDB
// for games, BHL for nature, and BoardGameGeek for board games unless this
// build has a token built in.
function updateKeyTip() {
    const tip = KEY_TIPS[ui.mediaType.value];
    ui.keyTip.hidden = !tip || tip.saved();
    if (tip) {
        // The sentence as text around the Settings button itself, which
        // keeps its click handler and its data-i18n label.
        const [before, after = ''] = t(tip.text).split('{settings}');
        ui.keyTip.replaceChildren(before, ui.keyTipSettings, after);
    }
}

// updateSampleButton names the selected media type in the tooltip of the
// "Sample CSV file" link (its text is markup).
function updateSampleButton() {
    const type = currentMediaType();
    ui.sampleCsv.title = type ? t('sample.linkTitle', {media: mediaNoun(type)}) : t('sample.linkTitleAny');
}

// updateTryExample shows Try an example for a media type with samples, its
// tooltip saying how many.
function updateTryExample() {
    const type = currentMediaType();
    const n = samples().length;
    ui.tryExample.hidden = !type || n === 0;
    ui.tryExample.title = type && n > 0 ? tn('download.tryExampleTitle', n, {noun: mediaNoun(type)}) : '';
}

// updateSources lists the sources tried for the selected media type, in
// order, under the media type buttons.
function updateSources() {
    const sources = currentMediaType()?.sources ?? [];
    ui.sources.hidden = sources.length === 0;
    ui.sources.textContent = sources.length ? t('download.sources', {sources: sources.join(', ')}) : '';
}

// updateBGGLogo shows the "Powered by BGG" logo under the sources while
// board games, which come from BoardGameGeek, are selected.
function updateBGGLogo() {
    ui.bggLogo.hidden = ui.mediaType.value !== 'boardgames';
}

function updateMediaType() {
    updateSources();
    updateBGGLogo();
    updatePlaceholder();
    updateFormat();
    updateKeyTip();
    updateSampleButton();
    updateTryExample();
    hideSampleStatus();
}

// fillMediaTypes lists the media types the view shows in the radio group,
// keeping the selection while it is shown, else selecting the shown
// default.
function fillMediaTypes() {
    const kept = ui.mediaType.value;
    ui.mediaType.replaceOptions(visibleItems(view, 'media', mediaTypes).map((type) => ({
        value: type.id,
        label: label('media', type.id, type.label),
        // icons.ts names an icon after each media type id.
        icon: isIconName(type.id) ? icon(type.id, 18) : undefined,
    })));
    ui.mediaType.value = chooseShown(view, 'media', mediaTypes, [kept]);
}

// rateLimitDeadline is when the currently shown wait ends (ms since epoch).
let rateLimitDeadline = 0;

function hideRateLimit() {
    window.clearInterval(rateLimitTimer);
    rateLimitTimer = undefined;
    rateLimitDeadline = 0;
    ui.rateLimit.hidden = true;
    ui.rateLimit.textContent = '';
}

// showRateLimit counts down a rate-limit wait once per second. Concurrent
// downloads can report overlapping waits, so a wait that ends before the one
// already shown is ignored: the countdown always shows the latest deadline.
function showRateLimit(ev: RateLimitEvent) {
    const seconds = Math.ceil(ev.seconds);
    if (!(seconds > 0)) return;
    const deadline = Date.now() + seconds * 1000;
    if (deadline <= rateLimitDeadline) return;
    hideRateLimit();
    rateLimitDeadline = deadline;
    const render = () => {
        const left = Math.ceil((rateLimitDeadline - Date.now()) / 1000);
        if (left <= 0) {
            hideRateLimit();
            return;
        }
        ui.rateLimit.textContent = t('download.rateLimit', {seconds: left, host: ev.host});
    };
    render();
    ui.rateLimit.hidden = false;
    rateLimitTimer = window.setInterval(render, 1000);
}

function updateProgress() {
    const pct = total > 0 ? (finished / total) * 100 : 0;
    ui.progressBar.style.width = `${pct}%`;
    ui.progressText.textContent = t('download.progress', {done: finished, total});
    ui.progress.setAttribute('aria-valuenow', String(finished));
    ui.progress.setAttribute('aria-valuemax', String(total));
}

function setRunning(on: boolean) {
    running = on;
    for (const control of [ui.mediaType, ui.importBtn, ui.tryExample, ui.items, ui.browse, ui.country, ui.start]) {
        control.disabled = on;
    }
    ui.start.hidden = on;
    ui.cancel.hidden = !on;
    ui.cancel.disabled = false;
    updateBusy();
}

// busy reports whether Go runs a job: a batch, or one Try again.
function busy(): boolean {
    return running || retrying !== null;
}

// updateBusy allows one job at a time: no Start or Try again while one
// runs.
function updateBusy() {
    ui.start.disabled = busy();
    for (const button of Array.from(ui.results.querySelectorAll<HTMLButtonElement>('button.retry'))) {
        button.disabled = busy();
    }
}

// canRetry reports whether searching again may find the item: it found
// no match or failed without a code (e.g. a network error); not a stopped
// one, an empty title or a media type without sources.
function canRetry(ev: ItemEvent): boolean {
    return ev.status === 'failed' && (!ev.code || ev.code === 'not_found');
}

// statusText is the translated name of an item status, for its icon.
function statusText(status: string): string {
    const key = `status.${status}`;
    return has(key) ? t(key) : status;
}

// failureText is why an item failed or was cancelled: the translated reason
// for its code, or Go's English error when there is no code.
function failureText(ev: ItemEvent): string {
    if (ev.code) {
        const key = `status.code.${ev.code}`;
        if (has(key)) return t(key);
    }
    return ev.error || statusText(ev.status);
}

// renderSticker shows a row's status as a sticker: Searching… (pending),
// Saved, No match or Failed, Stopped. Its aria-label stays the status name.
function renderSticker(row: HTMLLIElement, status: string, code = '') {
    const sticker = row.querySelector<HTMLElement>('.status')!;
    // A row showing its sticker shows no Try again.
    row.querySelector('button.retry')?.remove();
    sticker.hidden = false;
    sticker.className = `status sticker ${STICKERS[status] ?? 'sticker-stopped'}`;
    sticker.setAttribute('aria-label', statusText(status));
    const key = status === 'failed' && code === 'not_found' ? 'sticker.not_found' : `sticker.${status}`;
    sticker.replaceChildren(has(key) ? t(key) : statusText(status));
    if (status === 'ok') sticker.prepend(icon('check', 14));
    if (status === 'pending') {
        const dots = el('span', 'busy-dots');
        dots.setAttribute('aria-hidden', 'true');
        dots.append(el('span', '', '.'), el('span', '', '.'), el('span', '', '.'));
        sticker.append(dots);
    }
}

// renderPending shows a row waiting for its result: the item's creator (or
// "Waiting…") and the Searching sticker.
function renderPending(row: HTMLLIElement) {
    row.querySelector('.result-detail')!.textContent = row.dataset.creator || t('download.waiting');
    renderSticker(row, 'pending');
}

function renderRows(views: main.ItemView[]) {
    ui.results.replaceChildren();
    // "Results appear here." until there are rows, and the footer's rule
    // only under rows.
    ui.resultsEmpty.hidden = views.length > 0;
    ui.footer.classList.toggle('ruled', views.length > 0);
    rows = new Map();
    results = new Map();
    for (const v of views) {
        const row = el('li', 'result pending');
        row.dataset.creator = v.creator ?? '';
        // The cover slot: empty paper until the cover is saved.
        const thumb = el('div', 'result-thumb');
        thumb.setAttribute('aria-hidden', 'true');
        const body = el('div', 'result-body');
        body.append(el('div', 'result-title', v.title), el('div', 'result-detail'));
        row.append(thumb, body, el('span', 'status'));
        renderPending(row);
        ui.results.append(row);
        rows.set(v.index, row);
    }
}

// renderThumb fills a row's cover slot: the saved cover's thumbnail for an
// ok item (the paper slot again if it cannot load), a dashed slot with a
// search icon for a failed one, and the empty paper slot otherwise.
function renderThumb(row: HTMLLIElement, ev: ItemEvent) {
    const slot = row.querySelector<HTMLElement>('.result-thumb')!;
    const failed = ev.status === 'failed';
    slot.className = failed ? 'result-thumb missing' : 'result-thumb';
    if (failed) {
        if (!slot.querySelector('.icon')) slot.replaceChildren(icon('search', 18));
        return;
    }
    const url = ev.status === 'ok' ? ev.thumbUrl ?? '' : '';
    // A thumbnail that failed to load is not asked for again.
    if (!url || slot.dataset.broken === url) {
        slot.replaceChildren();
        return;
    }
    if (slot.querySelector('img')?.getAttribute('src') === url) return;
    const img = el('img');
    img.alt = '';
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
    img.addEventListener('error', () => {
        slot.dataset.broken = url;
        img.remove();
    });
    img.setAttribute('src', url);
    slot.replaceChildren(img);
}

// renderRetry puts Try again in place of a row's sticker (which stays, hidden,
// as the status holder).
function renderRetry(row: HTMLLIElement, ev: ItemEvent) {
    const sticker = row.querySelector<HTMLElement>('.status')!;
    sticker.hidden = true;
    const button = el('button', 'retry', t('download.tryAgain'));
    button.type = 'button';
    button.title = t('download.tryAgainTitle');
    button.disabled = busy();
    button.addEventListener('click', () => retryItem(ev.index));
    sticker.after(button);
}

// renderResult shows a finished item in its row.
function renderResult(row: HTMLLIElement, ev: ItemEvent) {
    row.className = `result ${ev.status}`;
    renderSticker(row, ev.status, ev.code);
    if (canRetry(ev)) renderRetry(row, ev);
    renderThumb(row, ev);
    const detail = row.querySelector<HTMLElement>('.result-detail')!;
    if (ev.status === 'ok') {
        // "Frank Herbert · from Apple Books"; the file and the match in
        // the tooltip.
        const from = ev.source ? t('download.from', {source: ev.source}) : '';
        detail.textContent = [ev.creator, from].filter(Boolean).join(' · ') || baseName(ev.path);
        detail.title = ev.matched ? `${t('download.matched', {matched: ev.matched})}\n${ev.path}` : ev.path;
    } else {
        detail.textContent = failureText(ev);
        detail.title = '';
    }
}

function applyResult(ev: ItemEvent) {
    if (retrying !== null && ev.index === retrying) {
        applyRetryResult(ev);
        return;
    }
    const row = rows.get(ev.index);
    if (!row) return;
    results.set(ev.index, ev);
    renderResult(row, ev);
    finished++;
    updateProgress();
    showFolderActions(true);
}

// showFolderActions shows or hides the footer actions on the job's folder:
// Open folder and Print these covers.
function showFolderActions(show: boolean) {
    ui.openFolder.hidden = !show;
    ui.printThese.hidden = !show;
}

function renderSummary(done: DoneEvent) {
    const downloaded = tn('download.downloaded', done.ok);
    const failed = tn('download.failed', done.failed);
    ui.summary.textContent = done.cancelled > 0
        ? t('download.summaryCancelled', {downloaded, failed, cancelled: tn('download.cancelled', done.cancelled)})
        : t('download.summary', {downloaded, failed});
}

// showDoneToast says how the download went: "12 covers saved" (or
// "Stopped: …"), "to Books 2026 · 1 had no match · 2 not searched" without
// the parts that are zero, and Open folder once a cover was saved.
function showDoneToast(done: DoneEvent) {
    const stopped = done.cancelled > 0;
    const path = jobFolder || ui.outputDir.value;
    const folder = baseName(path.replace(/[\\/]+$/, ''));
    const detail = [
        folder ? t('toast.to', {folder}) : '',
        done.failed > 0 ? tn('toast.noMatch', done.failed) : '',
        stopped ? tn('toast.notSearched', done.cancelled) : '',
    ].filter(Boolean).join(' · ');
    showToast({
        message: tn(stopped ? 'toast.stopped' : 'toast.saved', done.ok),
        detail,
        tone: done.ok > 0 && !stopped ? 'ok' : 'info',
        // The folder of this download, even once another one started.
        actions: done.ok > 0 ? [{label: t('download.openFolder'), run: () => openFolderAt(path)}] : [],
    });
}

function finishJob(done: DoneEvent) {
    setRunning(false);
    hideRateLimit();
    lastDone = done;
    renderSummary(done);
    showFolderActions(true);
    if (done.error) showError(done.error);
    else showDoneToast(done);
}

// --- actions ---------------------------------------------------------------

async function startDownload() {
    if (busy()) return;
    hideError();
    const country = ui.country.value.trim().toLowerCase();
    if (!/^[a-z]{2}$/.test(country)) {
        showError(t('download.errCountry'));
        ui.country.focus();
        return;
    }
    if (countItems(ui.items.value) === 0) {
        showError(hasCreator() ? t('download.errNoItems', {creator: creatorLabel()}) : t('download.errNoNames'));
        ui.items.focus();
        return;
    }

    setRunning(true);
    awaitingStart = true;
    earlyItems = [];
    earlyDone = null;
    const request = new main.StartRequest({
        mediaType: ui.mediaType.value,
        text: ui.items.value,
        outputDir: ui.outputDir.value,
        country,
    });
    try {
        const views = await Start(request);
        // The new job replaces the last one only once it has started: until
        // then the earlier rows, their summary and Try again keep their own
        // job's folder, media type and country.
        ui.summary.textContent = '';
        lastDone = null;
        showFolderActions(false);
        jobFolder = request.outputDir;
        jobMediaType = request.mediaType;
        jobCountry = request.country;
        total = views.length;
        finished = 0;
        renderRows(views);
        updateProgress();
    } catch (err) {
        awaitingStart = false;
        setRunning(false);
        showError(errorText(err));
        return;
    }
    awaitingStart = false;
    earlyItems.forEach(applyResult);
    earlyItems = [];
    if (earlyDone) finishJob(earlyDone);
    earlyDone = null;
}

// The summary's count of each item status.
const SUMMARY_COUNTS: Record<string, 'ok' | 'failed' | 'cancelled'> = {ok: 'ok', failed: 'failed', cancelled: 'cancelled'};

// retryItem searches every source again for the item of a finished row:
// the row waits (Searching…) until its new result arrives.
async function retryItem(index: number) {
    const before = results.get(index);
    const row = rows.get(index);
    if (!before || !row || busy()) return;
    hideError();
    retrying = index;
    retryBefore = before;
    retryAnswered = false;
    results.delete(index);
    row.className = 'result pending';
    // The plain paper slot while it searches.
    const slot = row.querySelector<HTMLElement>('.result-thumb')!;
    slot.className = 'result-thumb';
    slot.replaceChildren();
    renderPending(row);
    updateBusy();
    try {
        await RetryItem(new main.RetryRequest({
            mediaType: jobMediaType,
            title: before.title,
            creator: before.creator,
            outputDir: jobFolder,
            country: jobCountry,
            index,
        }));
    } catch (err) {
        if (retrying === index) endRetry();
        showError(errorText(err));
    }
}

// applyRetryResult shows the new result of the row Try again searched
// for, moving it in the summary from its old status to the new one; the
// progress stays (the item was done already). A stopped search is no
// result.
function applyRetryResult(ev: ItemEvent) {
    const row = rows.get(ev.index);
    // A search stopped with Esc or Stop found nothing new: endRetry puts
    // the old result back, Try again included.
    if (!row || ev.status === 'cancelled') return;
    retryAnswered = true;
    results.set(ev.index, ev);
    renderResult(row, ev);
    const from = SUMMARY_COUNTS[retryBefore?.status ?? ''];
    const to = SUMMARY_COUNTS[ev.status];
    if (lastDone && from && to && from !== to) {
        lastDone = {...lastDone, [from]: lastDone[from] - 1, [to]: lastDone[to] + 1};
        renderSummary(lastDone);
    }
}

// endRetry ends Try again; a row whose search gave no result shows its old
// one again.
function endRetry() {
    const index = retrying;
    const before = retryBefore;
    retrying = null;
    retryBefore = undefined;
    const row = index === null ? undefined : rows.get(index);
    if (row && before && !retryAnswered) {
        results.set(before.index, before);
        renderResult(row, before);
    }
    updateBusy();
}

async function cancelDownload() {
    ui.cancel.disabled = true;
    try {
        await Cancel();
    } catch (err) {
        showError(errorText(err));
        ui.cancel.disabled = false;
    }
}

// importCSV replaces the list with the items of a CSV file: the one read
// replaces the list, or "" (a cancelled dialog) leaves it.
async function importCSV(read: () => Promise<string> = ImportCSV) {
    hideError();
    try {
        const text = await read();
        if (text === '') return; // dialog cancelled
        ui.items.value = text;
        updateCount();
    } catch (err) {
        showError(t('download.errImport', {error: errorText(err)}));
    }
}

// importDropped imports the first .csv of the files dropped on the list,
// like Import CSV. Drops while another tab shows or a download runs (the
// list is disabled then) do nothing.
function importDropped(paths: string[]) {
    if ((appRoot.dataset.tab ?? 'download') !== 'download' || busy()) return;
    const csv = paths.find((path) => /\.csv$/i.test(path.trim()));
    if (!csv) {
        showError(t('download.errDropNotCSV'));
        return;
    }
    importCSV(() => ImportCSVPath(csv));
}

// tryExample replaces the list with the media type's samples; a list that
// had text can come back with the toast's Undo, unless it changed since.
function tryExample() {
    const lines = samples();
    if (running || lines.length === 0) return;
    const before = ui.items.value;
    const example = `${lines.join('\n')}\n`;
    ui.items.value = example;
    updateCount();
    if (before.trim() === '') return;
    showToast({
        message: t('download.exampleAdded'),
        tone: 'info',
        actions: [{
            label: t('download.undo'),
            run: () => {
                if (ui.items.value !== example) return;
                ui.items.value = before;
                updateCount();
            },
        }],
    });
}

// The timer that clears the "Saved …" note of the sample CSV button, and
// the path it names while it is shown.
let sampleStatusTimer: number | undefined;
let sampleSaved = '';

function hideSampleStatus() {
    window.clearTimeout(sampleStatusTimer);
    sampleSaved = '';
    ui.sampleStatus.textContent = '';
    ui.sampleStatus.title = '';
}

function renderSampleStatus() {
    if (!sampleSaved) return;
    ui.sampleStatus.textContent = t('download.saved', {file: baseName(sampleSaved)});
    ui.sampleStatus.title = sampleSaved;
}

async function saveSampleCSV() {
    // One save at a time: the dialog may not block the window on every
    // platform, and overlapping saves would mix up the "Saved" note.
    if (ui.sampleCsv.disabled) return;
    ui.sampleCsv.disabled = true;
    hideError();
    try {
        const path = await SaveSampleCSV(ui.mediaType.value);
        if (path === '') return; // dialog cancelled
        hideSampleStatus();
        sampleSaved = path;
        renderSampleStatus();
        sampleStatusTimer = window.setTimeout(hideSampleStatus, 5000);
    } catch (err) {
        showError(t('download.errSample', {error: errorText(err)}));
    } finally {
        ui.sampleCsv.disabled = false;
    }
}

async function browseFolder() {
    try {
        const dir = await ChooseFolder(ui.outputDir.value);
        if (dir) ui.outputDir.value = dir;
    } catch (err) {
        showError(errorText(err));
    }
}

async function openFolderAt(path: string) {
    try {
        await OpenFolder(path);
    } catch (err) {
        showError(errorText(err));
    }
}

function openFolder() {
    return openFolderAt(jobFolder || ui.outputDir.value);
}

// relabel shows the Download tab's dynamic text in the current language,
// keeping the selections, the typed list and the results.
function relabel() {
    fillMediaTypes();
    updateSources();
    updatePlaceholder();
    updateFormat();
    updateKeyTip();
    updateSampleButton();
    updateTryExample();
    renderSampleStatus();
    updateCount();
    updateProgress();
    for (const [index, row] of rows) {
        const ev = results.get(index);
        if (ev) renderResult(row, ev);
        else renderPending(row);
    }
    if (lastDone) renderSummary(lastDone);
}

// --- wiring ----------------------------------------------------------------

EventsOn('job:item', (ev: ItemEvent) => {
    if (awaitingStart) {
        earlyItems.push(ev);
        return;
    }
    applyResult(ev);
});

EventsOn('ratelimit:wait', showRateLimit);

EventsOn('job:retry-done', (done: RetryDoneEvent) => {
    if (done.index !== retrying) return;
    endRetry();
    if (done.error) showError(done.error);
});

EventsOn('job:done', (done: DoneEvent) => {
    if (awaitingStart) {
        earlyDone = done;
        return;
    }
    finishJob(done);
});

ui.items.addEventListener('input', updateCount);
ui.settingsOpen.addEventListener('click', () => settingsDialog?.open());
// The key tip opens Settings where the keys are.
ui.keyTipSettings.addEventListener('click', () => settingsDialog?.open('keys'));
ui.importBtn.addEventListener('click', () => importCSV());
ui.sampleCsv.addEventListener('click', saveSampleCSV);
ui.tryExample.addEventListener('click', tryExample);
ui.browse.addEventListener('click', browseFolder);
ui.start.addEventListener('click', startDownload);
ui.cancel.addEventListener('click', cancelDownload);
ui.openFolder.addEventListener('click', openFolder);
ui.bannerClose.addEventListener('click', hideError);
document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        startDownload();
    }
});

// --- tabs ------------------------------------------------------------------

// outputFolder is the download output folder; the print sheet starts there.
export function outputFolder(): string {
    return ui.outputDir.value;
}

const appRoot = byId<HTMLDivElement>('app');
const tabs = initTabs(byId<HTMLDivElement>('tabs'), (name) => {
    appRoot.dataset.tab = name;
    if (name === 'print') printSheet?.activate();
});

// applyView shows the sections and list items next shows: hidden tabs
// (the selected one moves to the first shown), the media types and the
// lists of Print covers and Make pages. Applying the view shown already
// changes nothing.
function applyView(next: View) {
    view = next;
    tabs.setHidden(hiddenSections(view));
    const type = ui.mediaType.value;
    fillMediaTypes();
    if (ui.mediaType.value !== type) updateMediaType();
    printSheet?.applyView(view);
    pagesTab?.applyView(view);
}

// Print these covers opens Print covers on the finished job's folder (the
// one Open folder opens), whatever folder was shown there before.
ui.printThese.addEventListener('click', () => {
    printSheet?.showFolder(jobFolder || ui.outputDir.value);
    tabs.select('print', true);
});

// Files dropped on a drop target, the list (style.css: --wails-drop-target);
// the Wails runtime marks it wails-drop-target-active while a file is
// dragged over it, which shows the drop overlay.
OnFileDrop((_x, _y, paths) => importDropped(paths), true);

// Esc stops a running download, like Stop (or a Try again search), while the Download tab shows and
// Esc has nothing else to close: an open dialog (Settings), the lettering
// font picker, or the toast that has focus (it closes the toast instead).
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !busy() || (running && ui.cancel.disabled)) return;
    if ((appRoot.dataset.tab ?? 'download') !== 'download') return;
    if (document.querySelector('dialog[open], .font-picker-button[aria-expanded="true"]')) return;
    if (document.activeElement?.closest('.toast-stack')) return;
    e.preventDefault();
    cancelDownload();
});

// Ctrl/Cmd+P saves the PDF on Print covers and Make pages (see shortcuts.ts).
bindSaveShortcut({tab: 'print', button: byId<HTMLButtonElement>('export-pdf'), currentTab: () => appRoot.dataset.tab ?? 'download'});
bindSaveShortcut({tab: 'pages', button: byId<HTMLButtonElement>('pages-export'), currentTab: () => appRoot.dataset.tab ?? 'download'});

// The quick tour, from the header's ? button (and once on its own, see
// showTourOnce). It starts on the Download tab. Ending it the first time
// remembers it was seen; a failure to save only means it shows again at the
// next start.
let tourSeen = true;
const tour = initTour({
    button: byId<HTMLButtonElement>('tour-open'),
    beforeStart: () => tabs.select('download'),
    onEnd: () => {
        if (tourSeen) return;
        tourSeen = true;
        MarkTourSeen().catch((err) => console.warn(`Could not remember the quick tour: ${errorText(err)}`));
    },
});

// Ctrl+Enter starts a download; it does nothing outside the Download tab or
// while the Settings dialog or the quick tour is shown. This capture
// listener runs before the document listener above.
window.addEventListener('keydown', (e) => {
    const tab = appRoot.dataset.tab ?? 'download';
    const blocked = tab !== 'download' || (settingsDialog?.isOpen() ?? false) || tour.isOpen();
    if (blocked && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.stopPropagation();
    }
}, true);

// The settings read at startup, for the remembered tab options; undefined
// when they cannot be read.
let startSettings: settings.Settings | undefined;

// startLanguage applies the saved language setting, or the system language
// when there is none or it cannot be read, before any text is shown; the
// saved theme is applied as soon as it is read (System when it cannot be).
async function startLanguage() {
    let setting = '';
    try {
        startSettings = await GetSettings();
        applyTheme(startSettings.theme);
        setting = startSettings.language || '';
    } catch (err) {
        console.warn(`Could not read the language setting: ${errorText(err)}`);
    }
    await useLanguage(setting);
    applyDom(document);
}

async function init() {
    await startLanguage();
    // The saved view, before the tabs show: with Download hidden the app
    // opens on Print covers, which loads its folder once it is known.
    applyView(startSettings?.view);
    savedPrintStyle = startSettings?.printStyle ?? '';
    // On a language change: static markup first, then each module's text.
    onLangChange(() => applyDom(document));
    onLangChange(relabel);
    // The view applies again whenever the settings are read or saved.
    settingsDialog = initSettings({
        onChange: () => {
            updateKeyTip();
            applyView(settingsDialog?.view());
            // Go prints in the saved printable style: a new one redraws
            // the previews.
            savedPrintStyle = settingsDialog?.printStyle() ?? savedPrintStyle;
            printSheet?.refreshPreview();
            pagesTab?.refreshPreview();
        },
    });
    initBGGLogo(ui.bggLogo);
    // Not awaited: the tip updates when the answer arrives. A failure
    // leaves the tip asking for a token, which is still accurate advice.
    HasBuiltInBGGToken().then((has) => {
        builtInBGGToken = has;
        updateKeyTip();
    }, (err) => {
        console.warn(`Could not ask for a built-in BoardGameGeek token: ${errorText(err)}`);
    });
    printSheet = initPrint({
        outputFolder,
        showError,
        hideError,
        mediaTypes: () => mediaTypes,
        mediaType: () => ui.mediaType.value,
        savedPrefs: startSettings?.print,
        view,
        goToDownload: () => tabs.select('download', true),
        printStyle,
    });
    pagesTab = initPages({
        // Where Print covers exports too.
        defaultDir: () => printSheet?.folder() ?? outputFolder(),
        showError,
        hideError,
        savedPrefs: startSettings?.pages,
        view,
        printStyle,
    });
    try {
        mediaTypes = await MediaTypes();
        fillMediaTypes();
        ui.outputDir.value = await DefaultOutputDir();
    } catch (err) {
        showError(errorText(err));
    }
    updateMediaType();
    updateCount();
    updateProgress();
    if (appRoot.dataset.tab === 'print') printSheet.activate();
    else ui.items.focus();
    // The first run on this computer opens Settings, once: Go writes the
    // settings file when it answers. A failure only skips it.
    let first = false;
    try {
        first = await FirstRun();
        if (first) settingsDialog.open();
    } catch (err) {
        console.warn(`Could not ask whether this is the first run: ${errorText(err)}`);
    }
    showTourOnce(first);
}

// showTourOnce starts the quick tour when the saved settings say it was
// never seen (unreadable settings show nothing): at once, or on the first
// run once Settings closes.
function showTourOnce(afterSettings: boolean) {
    if (!startSettings || startSettings.tourSeen) return;
    tourSeen = false;
    if (afterSettings) {
        byId<HTMLDialogElement>('settings-dialog').addEventListener('close', () => tour.start(), {once: true});
    } else {
        tour.start();
    }
}

init();
