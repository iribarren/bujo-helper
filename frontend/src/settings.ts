import {GetSettings, SaveSettings} from '../wailsjs/go/main/App';
import {main, settings} from '../wailsjs/go/models';
import {BrowserOpenURL} from '../wailsjs/runtime/runtime';
import {onLangChange, t} from './i18n';
import {icon} from './icons';
import {useLanguage} from './language';
import {fontFamily, letteringFonts} from './lettering';
import {initRadioGroup} from './radioGroup';
import {initTabs} from './tabs';
import {applyTheme} from './theme';
import type {View} from './view';
import {initViewConfig} from './viewConfig';
import bggLogoLight from './assets/powered-by-bgg-rgb.svg';
import bggLogoDark from './assets/powered-by-bgg-reversed-rgb.svg';

// The Settings dialog, in three tabs saved together: General (the UI
// language, the colour theme: System, Light or Dark, the printable style of
// Print covers and Make pages: Classic or Cozy, and the sections and
// list items the app shows, see viewConfig.ts), API keys (the TMDB API key
// and the TMDB attribution notice, the IGDB (Twitch) Client ID and Client
// Secret, the Biodiversity Heritage Library (BHL) API key and the
// BoardGameGeek token) and About, which lists the bundled lettering fonts
// with their licences and credits BoardGameGeek with its "Powered by BGG"
// logo.

// SettingsTab names a tab of the dialog (its data-tab).
export type SettingsTab = 'general' | 'keys' | 'about';

export interface SettingsDialog {
    // open shows the dialog on tab (General by default), prefilled with the
    // saved settings.
    open(tab?: SettingsTab): void;
    // isOpen reports whether the dialog is shown.
    isOpen(): boolean;
    // hasTMDBKey reports whether a TMDB API key is saved.
    hasTMDBKey(): boolean;
    // hasIGDBCredentials reports whether an IGDB Client ID and Client
    // Secret are both saved.
    hasIGDBCredentials(): boolean;
    // hasBHLKey reports whether a BHL API key is saved.
    hasBHLKey(): boolean;
    // hasBGGToken reports whether a BoardGameGeek token is saved (a token
    // built into the app is not a saved one).
    hasBGGToken(): boolean;
    // view is the saved view: the sections and list items shown (undefined
    // in older settings files, which show everything).
    view(): View;
    // printStyle is the saved printable style: "" for Classic, "cozy" for
    // Cozy. Go prints with it; previews refresh when it changes.
    printStyle(): string;
}

export interface SettingsOptions {
    // onChange is called when the saved settings are loaded or saved:
    // at startup, each time the dialog opens and after a save.
    onChange(): void;
}

function byId<T extends HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node) throw new Error(`missing #${id}`);
    return node as T;
}

// initBGGLogo fills the "Powered by BGG" logo link: the official logo for
// light backgrounds and its reversed variant for dark ones (style.css shows
// the one matching the theme), opening BoardGameGeek in the system browser.
export function initBGGLogo(link: HTMLAnchorElement): void {
    const light = link.querySelector<HTMLImageElement>('.bgg-logo-light');
    const dark = link.querySelector<HTMLImageElement>('.bgg-logo-dark');
    if (light) light.src = bggLogoLight;
    if (dark) dark.src = bggLogoDark;
    link.addEventListener('click', (e) => {
        e.preventDefault();
        BrowserOpenURL(link.href);
    });
}

function errorText(err: unknown): string {
    if (err instanceof Error) return err.message;
    return String(err);
}

interface About {
    // load lists the fonts, once; a failure shows and the next call retries.
    load(): void;
}

// initAbout fills the About section: one <details> per bundled font, from
// the list the Lettering controls already loaded (letteringFonts), with its
// licence name. A licence text is fetched from its served URL the first time
// its entry opens and shown in a scrollable <pre>, so the webview never
// navigates away. A failed fetch shows why and is tried again at the next
// open.
function initAbout(): About {
    const list = byId<HTMLUListElement>('about-fonts');
    const status = byId<HTMLParagraphElement>('about-fonts-status');
    // Relabels the dynamic text of each entry for the current language.
    const relabels: Array<() => void> = [];
    let listed = false;
    let loading = false;
    let listError = '';

    function showListError() {
        status.textContent = listError ? t('lettering.errFonts', {error: listError}) : '';
    }

    function fontEntry(font: main.LetteringFontInfo): HTMLLIElement {
        const item = document.createElement('li');
        const details = document.createElement('details');
        details.dataset.font = font.id;
        const summary = document.createElement('summary');
        const name = document.createElement('span');
        name.className = 'about-font-name';
        // Written in its own font: letteringFonts declared its @font-face.
        name.style.fontFamily = fontFamily(font.id);
        // The default font is named by its family, not "Default".
        if (font.default) name.dataset.i18n = 'about.goFonts';
        const licence = document.createElement('span');
        licence.className = 'about-font-licence';
        licence.textContent = font.licence;
        summary.append(name, ' ', licence);
        const message = document.createElement('p');
        message.className = 'settings-status error';
        message.setAttribute('role', 'alert');
        const text = document.createElement('pre');
        text.className = 'licence-text';
        // Focusable, so the keyboard can scroll it.
        text.tabIndex = 0;
        text.hidden = true;
        details.append(summary, message, text);
        item.append(details);

        // "idle" until the text loads; a failure returns to "idle".
        let state: 'idle' | 'loading' | 'done' = 'idle';
        let error = '';

        function relabel() {
            const fontName = font.default ? t('about.goFonts') : font.label;
            name.textContent = fontName;
            text.setAttribute('aria-label', t('about.licenceTitle', {font: fontName}));
            if (state === 'loading') text.textContent = t('about.loading');
            message.textContent = error ? t('about.errLicence', {error}) : '';
        }

        details.addEventListener('toggle', async () => {
            if (!details.open || state !== 'idle') return;
            state = 'loading';
            error = '';
            text.hidden = false;
            details.setAttribute('aria-busy', 'true');
            relabel();
            try {
                const res = await fetch(font.licenceUrl);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                text.textContent = await res.text();
                state = 'done';
            } catch (err) {
                error = errorText(err);
                text.textContent = '';
                text.hidden = true;
                state = 'idle';
            } finally {
                details.removeAttribute('aria-busy');
            }
            relabel();
        });

        relabels.push(relabel);
        relabel();
        return item;
    }

    onLangChange(() => {
        for (const relabel of relabels) relabel();
        showListError();
    });

    return {
        load() {
            if (listed || loading) return;
            loading = true;
            letteringFonts().then((fonts) => {
                list.replaceChildren(...fonts.map(fontEntry));
                listed = true;
                listError = '';
            }, (err) => {
                listError = errorText(err);
            }).finally(() => {
                loading = false;
                showListError();
            });
        },
    };
}

export function initSettings(opts: SettingsOptions): SettingsDialog {
    const ui = {
        dialog: byId<HTMLDialogElement>('settings-dialog'),
        tabs: byId<HTMLDivElement>('settings-tabs'),
        language: byId<HTMLSelectElement>('language'),
        theme: byId<HTMLDivElement>('theme'),
        printStyle: byId<HTMLDivElement>('print-style'),
        view: byId<HTMLDivElement>('view-config'),
        key: byId<HTMLInputElement>('tmdb-key'),
        toggle: byId<HTMLButtonElement>('tmdb-key-toggle'),
        igdbId: byId<HTMLInputElement>('igdb-id'),
        igdbSecret: byId<HTMLInputElement>('igdb-secret'),
        igdbToggle: byId<HTMLButtonElement>('igdb-secret-toggle'),
        bhlKey: byId<HTMLInputElement>('bhl-key'),
        bhlToggle: byId<HTMLButtonElement>('bhl-key-toggle'),
        bggToken: byId<HTMLInputElement>('bgg-token'),
        bggToggle: byId<HTMLButtonElement>('bgg-token-toggle'),
        links: [
            byId<HTMLAnchorElement>('tmdb-link'),
            byId<HTMLAnchorElement>('twitch-link'),
            byId<HTMLAnchorElement>('bhl-link'),
            byId<HTMLAnchorElement>('bgg-link'),
        ],
        status: byId<HTMLSpanElement>('settings-status'),
        save: byId<HTMLButtonElement>('settings-save'),
        close: byId<HTMLButtonElement>('settings-close'),
    };

    const tabs = initTabs(ui.tabs, () => {});

    const theme = initRadioGroup(ui.theme, () => setStatus(''));

    // themeSwatch is the little paper sample before a theme's name: paper,
    // night journal, or half of each for System (style.css colours it).
    function themeSwatch(kind: 'system' | 'light' | 'dark'): HTMLSpanElement {
        const swatch = document.createElement('span');
        swatch.className = `theme-swatch theme-swatch-${kind}`;
        return swatch;
    }

    // labelThemes names the theme radios in the current language, keeping
    // the checked one.
    function labelThemes() {
        theme.replaceOptions([
            {value: '', label: t('settings.themeSystem'), icon: themeSwatch('system')},
            {value: 'light', label: t('settings.themeLight'), icon: themeSwatch('light')},
            {value: 'dark', label: t('settings.themeDark'), icon: themeSwatch('dark')},
        ]);
    }

    const printStyle = initRadioGroup(ui.printStyle, () => setStatus(''));

    // labelPrintStyles names the printable style radios in the current
    // language, keeping the checked one. "" is Classic, the default.
    function labelPrintStyles() {
        printStyle.replaceOptions([
            {value: '', label: t('settings.printStyleClassic')},
            {value: 'cozy', label: t('settings.printStyleCozy')},
        ]);
    }

    const view = initViewConfig(ui.view, () => setStatus(''));

    const about = initAbout();
    initBGGLogo(byId<HTMLAnchorElement>('bgg-logo-about'));

    let current = new settings.Settings({
        tmdbApiKey: '',
        igdbClientId: '',
        igdbClientSecret: '',
        bhlApiKey: '',
        bggToken: '',
        language: '',
        theme: '',
        printStyle: '',
    });

    function setStatus(text: string, kind: '' | 'ok' | 'error' = '') {
        ui.status.textContent = text;
        ui.status.className = `settings-status ${kind}`.trim();
    }

    // showSecret shows or masks a secret input. Its toggle is an eye button
    // named "Show key" (the markup), pressed while the key shows; its
    // tooltip says what a click does.
    function showSecret(input: HTMLInputElement, toggle: HTMLButtonElement, on: boolean) {
        input.type = on ? 'text' : 'password';
        toggle.setAttribute('aria-pressed', String(on));
        toggle.title = t(on ? 'settings.hideKey' : 'settings.showKey');
        toggle.replaceChildren(icon(on ? 'eye-off' : 'eye'));
    }

    // labelToggles names the secret toggles for how their inputs are shown.
    function labelToggles() {
        showSecret(ui.key, ui.toggle, ui.key.type === 'text');
        showSecret(ui.igdbSecret, ui.igdbToggle, ui.igdbSecret.type === 'text');
        showSecret(ui.bhlKey, ui.bhlToggle, ui.bhlKey.type === 'text');
        showSecret(ui.bggToken, ui.bggToggle, ui.bggToken.type === 'text');
    }

    // fill shows the current settings in the inputs.
    function fill() {
        ui.language.value = current.language || '';
        theme.value = current.theme || '';
        printStyle.value = current.printStyle || '';
        // Older settings files have no view: everything is shown.
        view.fill(current.view);
        ui.key.value = current.tmdbApiKey || '';
        ui.igdbId.value = current.igdbClientId || '';
        ui.igdbSecret.value = current.igdbClientSecret || '';
        ui.bhlKey.value = current.bhlApiKey || '';
        ui.bggToken.value = current.bggToken || '';
    }

    async function load(): Promise<void> {
        current = await GetSettings();
        opts.onChange();
    }

    // The element each tab focuses when the dialog opens on it.
    const firstFocus: Record<SettingsTab, () => HTMLElement> = {
        general: () => ui.language,
        keys: () => ui.key,
        about: () => byId('settings-tab-about'),
    };

    async function open(tab: SettingsTab) {
        tabs.select(tab);
        about.load();
        // The lists load once; a list that failed loads again at the next
        // open.
        void view.load();
        setStatus('');
        showSecret(ui.key, ui.toggle, false);
        showSecret(ui.igdbSecret, ui.igdbToggle, false);
        showSecret(ui.bhlKey, ui.bhlToggle, false);
        showSecret(ui.bggToken, ui.bggToggle, false);
        try {
            await load();
        } catch (err) {
            setStatus(t('settings.errRead', {error: errorText(err)}), 'error');
        }
        fill();
        if (!ui.dialog.open) ui.dialog.showModal();
        firstFocus[tab]().focus();
    }

    let saving = false;

    async function save() {
        // Enter in a field bypasses the disabled button, so guard here.
        if (saving) return;
        saving = true;
        ui.save.disabled = true;
        setStatus(t('settings.saving'));
        // The theme shown once saved: the one sent, whatever is clicked
        // while saving.
        const savedTheme = theme.value;
        const savedView = view.read();
        try {
            await SaveSettings(new settings.Settings({
                tmdbApiKey: ui.key.value,
                igdbClientId: ui.igdbId.value,
                igdbClientSecret: ui.igdbSecret.value,
                bhlApiKey: ui.bhlKey.value,
                bggToken: ui.bggToken.value,
                language: ui.language.value,
                theme: savedTheme,
                // Go keeps only what is sent: leaving it out would print
                // Classic again.
                printStyle: printStyle.value,
                view: savedView,
            }));
        } catch (err) {
            setStatus(errorText(err), 'error');
            return;
        } finally {
            saving = false;
            ui.save.disabled = false;
        }
        applyTheme(savedTheme);
        // Switch the UI (and Go) to the saved language before saying so.
        await useLanguage(ui.language.value);
        try {
            await load();
            fill();
            setStatus(t('settings.saved'), 'ok');
        } catch (err) {
            setStatus(t('settings.errReload', {error: errorText(err)}), 'error');
        }
    }

    ui.toggle.addEventListener('click', () => showSecret(ui.key, ui.toggle, ui.key.type === 'password'));
    ui.igdbToggle.addEventListener('click', () =>
        showSecret(ui.igdbSecret, ui.igdbToggle, ui.igdbSecret.type === 'password'));
    ui.bhlToggle.addEventListener('click', () => showSecret(ui.bhlKey, ui.bhlToggle, ui.bhlKey.type === 'password'));
    ui.bggToggle.addEventListener('click', () =>
        showSecret(ui.bggToken, ui.bggToggle, ui.bggToken.type === 'password'));
    for (const link of ui.links) {
        link.addEventListener('click', (e) => {
            // Open the page in the system browser; never navigate the webview.
            e.preventDefault();
            BrowserOpenURL(link.href);
        });
    }
    ui.save.addEventListener('click', save);
    ui.language.addEventListener('change', () => setStatus(''));
    for (const input of [ui.key, ui.igdbId, ui.igdbSecret, ui.bhlKey, ui.bggToken]) {
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                save();
            }
        });
        input.addEventListener('input', () => setStatus(''));
    }
    ui.close.addEventListener('click', () => ui.dialog.close());
    // Escape closes a modal <dialog> natively (the "cancel" event).

    labelToggles();
    labelThemes();
    labelPrintStyles();
    // The status line is cleared on a language change: it may name the
    // previous language's message.
    onLangChange(() => {
        labelToggles();
        labelThemes();
        labelPrintStyles();
        setStatus('');
    });

    load().catch(() => {
        // The app still works without saved settings; open() shows the error.
    });

    return {
        open: (tab = 'general') => void open(tab),
        isOpen: () => ui.dialog.open,
        hasTMDBKey: () => (current.tmdbApiKey || '').trim() !== '',
        hasIGDBCredentials: () =>
            (current.igdbClientId || '').trim() !== '' && (current.igdbClientSecret || '').trim() !== '',
        hasBHLKey: () => (current.bhlApiKey || '').trim() !== '',
        hasBGGToken: () => (current.bggToken || '').trim() !== '',
        view: () => current.view,
        printStyle: () => current.printStyle || '',
    };
}
