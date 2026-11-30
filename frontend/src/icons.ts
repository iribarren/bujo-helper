// Icons: the app's line icons, drawn in the text colour (currentColor) on a
// 24-unit grid with round stroke ends, from the design canvas. Each entry is
// the inner markup of one icon, written here and never built from user
// data; icon() parses it into a new SVG element, hidden from assistive
// technology (the button or label beside it carries the name).

const ICONS = {
    // Tabs and header.
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    printer: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
    pencil: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
    question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4"/>'
        + '<circle cx="12" cy="16.8" r=".7"/>',
    sliders: '<path d="M4 7h9M18 7h2M4 17h3M12 17h8"/><circle cx="15.5" cy="7" r="2.3"/><circle cx="9.5" cy="17" r="2.3"/>',

    // Actions.
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    upload: '<path d="M12 15V4M7 9l5-5 5 5M5 20h14"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5M4 4v3h3M4 13a8 8 0 0 0 14.5 4.5M20 20v-3h-3"/>',
    more: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    'chevron-left': '<path d="M15 6l-6 6 6 6"/>',
    'chevron-right': '<path d="M9 6l6 6-6 6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".7"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.2"/>',
    lightbulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
    // Settings: the API keys tab and the Show key toggles.
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l2.5 2.5M14 9l2 2"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    'eye-off': '<path d="M2.5 12S6 5.5 12 5.5c1.6 0 3 .4 4.3 1M21.5 12s-3.5 6.5-9.5 6.5c-1.6 0-3-.4-4.3-1"/>'
        + '<path d="M9.9 14.1a2.8 2.8 0 0 1 4.2-4.2M4 20L20 4"/>',

    // Media types, keyed by their Go ID.
    books: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    movies: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 10h4M3 14h4M17 10h4M17 14h4"/>',
    tv: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M8 3l4 4 4-4"/>',
    albums: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>',
    games: '<rect x="2" y="7" width="20" height="11" rx="5.5"/><path d="M7 10.5v4M5 12.5h4"/>'
        + '<circle cx="16" cy="11.5" r=".9"/><circle cx="18" cy="13.8" r=".9"/>',
    anime: '<path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/>',
    manga: '<path d="M3 5h6a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H3zM21 5h-6a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h7z"/>',
    artworks: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/>'
        + '<circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>',
    places: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    nature: '<path d="M5 19c0-9 5-14 15-14 0 10-5 15-14 15"/><path d="M5 19c3-4 6-7 10-9"/>',
    products: '<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 11h2a2 2 0 0 1 0 4h-2"/><path d="M8 3v3M12 3v3"/>',
    boardgames: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1"/><circle cx="15" cy="15" r="1"/>'
        + '<circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/>',
    podcasts: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',

    // Page kinds (Make pages), keyed by their Go ID.
    dotgrid: '<rect x="4" y="3" width="16" height="18" rx="2.5"/>'
        + '<circle cx="9" cy="8.5" r=".5"/><circle cx="12" cy="8.5" r=".5"/><circle cx="15" cy="8.5" r=".5"/>'
        + '<circle cx="9" cy="12" r=".5"/><circle cx="12" cy="12" r=".5"/><circle cx="15" cy="12" r=".5"/>'
        + '<circle cx="9" cy="15.5" r=".5"/><circle cx="12" cy="15.5" r=".5"/><circle cx="15" cy="15.5" r=".5"/>',
    moon: '<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'
        + '<path d="M8 14h2M14 14h2M8 17h2"/>',
    habits: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8 12.3l2.7 2.7L16 9.5"/>',
    quotes: '<path d="M5 17c2.8-1 4.5-3.6 4.5-7.2V7H5v4.5h4.5M14.5 17c2.8-1 4.5-3.6 4.5-7.2V7h-4.5v4.5H19"/>',
    map: '<path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
    recipes: '<path d="M4 11h16v3.5a5.5 5.5 0 0 1-5.5 5.5h-5A5.5 5.5 0 0 1 4 14.5z"/><path d="M2.5 11h19"/>'
        + '<path d="M9 8c0-1.2 1-1.6 1-2.8M14 8c0-1.2 1-1.6 1-2.8"/>',
    conversions: '<path d="M5 5h11v12a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z"/><path d="M16 8.5h2a1.5 1.5 0 0 1 1.5 1.5v3'
        + 'a1.5 1.5 0 0 1-1.5 1.5h-2"/><path d="M8.5 9h3M8.5 12.5h2M8.5 16h3"/>',
    plants: '<path d="M7 14h10l-1.4 6.5H8.4z"/><path d="M12 14V9"/>'
        + '<path d="M12 10.5c0-3.3 2.2-5.5 5.5-5.5 0 3.3-2.2 5.5-5.5 5.5zM12 12c0-2.8-1.9-4.5-4.8-4.5 0 2.8 1.9 4.5 4.8 4.5z"/>',
} as const satisfies Record<string, string>;

export type IconName = keyof typeof ICONS;

// The names of every icon, in the order above.
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

const SVG_NS = 'http://www.w3.org/2000/svg';

// isIconName is whether name names an icon, e.g. a data-icon attribute.
export function isIconName(name: string | undefined): name is IconName {
    return name !== undefined && Object.hasOwn(ICONS, name);
}

// icon draws the icon name, size units wide and tall. An unknown name draws
// an empty icon rather than failing, so a mistyped data-icon leaves a blank
// space instead of breaking the page.
export function icon(name: IconName, size = 20): SVGSVGElement {
    const body = isIconName(name) ? ICONS[name] : '';
    const parsed = new DOMParser().parseFromString(`<svg xmlns="${SVG_NS}">${body}</svg>`, 'image/svg+xml');
    const svg = document.createElementNS(SVG_NS, 'svg');
    for (const [attribute, value] of [
        ['width', String(size)],
        ['height', String(size)],
        ['viewBox', '0 0 24 24'],
        ['fill', 'none'],
        ['stroke', 'currentColor'],
        ['stroke-width', '1.8'],
        ['stroke-linecap', 'round'],
        ['stroke-linejoin', 'round'],
        ['aria-hidden', 'true'],
        ['focusable', 'false'],
    ]) {
        svg.setAttribute(attribute, value);
    }
    svg.classList.add('icon');
    for (const child of Array.from(parsed.documentElement.children)) {
        svg.append(document.importNode(child, true));
    }
    return svg;
}

// Sketches: small coloured drawings of what each print format prints, on a
// 40 × 34 grid, from the design canvas (Print covers' format tiles), and the
// empty gallery's doodle. Colours come from classes (style.css, .sketch
// .f-* fills and .s-* strokes), so both themes style them.
const SKETCHES = {
    covers: '<rect class="f-peach" x="3" y="3" width="9" height="13" rx="1.5"/>'
        + '<rect class="f-moss" x="15.5" y="3" width="9" height="13" rx="1.5"/>'
        + '<rect class="f-sand" x="28" y="3" width="9" height="13" rx="1.5"/>'
        + '<rect class="f-violet" x="3" y="18" width="9" height="13" rx="1.5"/>'
        + '<rect class="f-sky" x="15.5" y="18" width="9" height="13" rx="1.5"/>'
        + '<rect class="f-night" x="28" y="18" width="9" height="13" rx="1.5"/>',
    cards: '<rect class="f-paper s-line" x="2" y="4" width="36" height="26" rx="3" stroke-width="1.5"/>'
        + '<rect class="f-peach" x="6" y="8" width="10" height="15" rx="1"/>'
        + '<path class="s-line" d="M20 10h14M20 15h14M20 20h10" stroke-width="1.5" stroke-linecap="round"/>'
        + '<path class="f-star" d="M20 25.5l1 2 2-.3-1.5 1.4.4 2-1.9-1-1.9 1 .4-2-1.5-1.4 2 .3z"/>',
    spines: '<rect class="f-rose" x="4" y="4" width="6" height="26" rx="1"/>'
        + '<rect class="f-moss" x="11" y="7" width="7" height="23" rx="1"/>'
        + '<rect class="f-sand" x="19" y="3" width="5" height="27" rx="1"/>'
        + '<rect class="f-violet" x="25" y="9" width="8" height="21" rx="1"/>'
        + '<path class="s-ink" d="M2 31h36" stroke-width="1.5" stroke-linecap="round"/>',
    stubs: '<path class="f-rose-soft s-rose" d="M3 9h34v5a3 3 0 0 0 0 6v5H3v-5a3 3 0 0 0 0-6z" stroke-width="1.5"/>'
        + '<path class="s-rose" d="M27 10v14" stroke-width="1.5" stroke-dasharray="2 2"/>'
        + '<rect class="f-navy" x="7" y="12" width="6" height="10" rx="1"/>',
    fullpage: '<rect class="f-paper s-line" x="9" y="1" width="22" height="32" rx="2" stroke-width="1.5"/>'
        + '<path class="s-rose" d="M13 6h14" stroke-width="2" stroke-linecap="round"/>'
        + '<rect class="f-peach" x="12.5" y="10" width="4.5" height="7" rx=".8"/>'
        + '<rect class="f-moss" x="17.75" y="10" width="4.5" height="7" rx=".8"/>'
        + '<rect class="f-sand" x="23" y="10" width="4.5" height="7" rx=".8"/>'
        + '<rect class="f-violet" x="12.5" y="19" width="4.5" height="7" rx=".8"/>'
        + '<rect class="f-sky" x="17.75" y="19" width="4.5" height="7" rx=".8"/>',
    checklist: '<rect class="s-ink" x="5" y="5" width="6" height="6" rx="1.5" stroke-width="1.5"/>'
        + '<path class="s-sage" d="M6.5 8l1.3 1.3L10 6.8" stroke-width="1.6" stroke-linecap="round"/>'
        + '<rect class="f-peach" x="13" y="4" width="4" height="7" rx=".8"/>'
        + '<path class="s-line" d="M20 8h15" stroke-width="1.5" stroke-linecap="round"/>'
        + '<rect class="s-ink" x="5" y="15" width="6" height="6" rx="1.5" stroke-width="1.5"/>'
        + '<rect class="f-violet" x="13" y="14" width="4" height="7" rx=".8"/>'
        + '<path class="s-line" d="M20 18h15" stroke-width="1.5" stroke-linecap="round"/>'
        + '<rect class="s-ink" x="5" y="25" width="6" height="6" rx="1.5" stroke-width="1.5"/>'
        + '<rect class="f-moss" x="13" y="24" width="4" height="7" rx=".8"/>'
        + '<path class="s-line" d="M20 28h11" stroke-width="1.5" stroke-linecap="round"/>',
    polaroid: '<g transform="rotate(-5 20 16)">'
        + '<rect class="f-paper s-line" x="9" y="2" width="22" height="28" rx="1.5" stroke-width="1.5"/>'
        + '<rect class="f-sky" x="12" y="5" width="16" height="16"/>'
        + '<path class="s-plum" d="M14 26h10" stroke-width="1.5" stroke-linecap="round"/></g>',
    // Any other format: a sheet with lines.
    sheet: '<rect class="f-paper s-line" x="9" y="1" width="22" height="32" rx="2" stroke-width="1.5"/>'
        + '<path class="s-line" d="M13 8h14M13 13h14M13 18h14M13 23h9" stroke-width="1.5" stroke-linecap="round"/>',
} as const;

// The empty gallery: three tilted covers, a dashed line and a star, on a
// 120 × 96 grid.
const EMPTY_DOODLE = '<rect class="f-rose-soft s-rose" x="22" y="14" width="34" height="50" rx="4" stroke-width="2" transform="rotate(-8 39 39)"/>'
    + '<rect class="f-butter s-gold" x="48" y="10" width="34" height="50" rx="4" stroke-width="2"/>'
    + '<rect class="f-sage-soft s-sage" x="74" y="16" width="34" height="50" rx="4" stroke-width="2" transform="rotate(7 91 41)"/>'
    + '<path class="s-line" d="M30 82c20 6 48 6 68-2" stroke-width="2" stroke-linecap="round" stroke-dasharray="4 5"/>'
    + '<path class="f-star" d="M100 6l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>';

export type SketchName = keyof typeof SKETCHES;

export const SKETCH_NAMES = Object.keys(SKETCHES) as SketchName[];

// drawing parses body into a new hidden SVG of the given grid and size,
// with the class names given.
function drawing(body: string, width: number, height: number, className: string): SVGSVGElement {
    const parsed = new DOMParser().parseFromString(`<svg xmlns="${SVG_NS}">${body}</svg>`, 'image/svg+xml');
    const svg = document.createElementNS(SVG_NS, 'svg');
    for (const [attribute, value] of [
        ['width', String(width)],
        ['height', String(height)],
        ['viewBox', `0 0 ${width} ${height}`],
        ['fill', 'none'],
        ['aria-hidden', 'true'],
        ['focusable', 'false'],
    ]) {
        svg.setAttribute(attribute, value);
    }
    svg.setAttribute('class', className);
    for (const child of Array.from(parsed.documentElement.children)) {
        svg.append(document.importNode(child, true));
    }
    return svg;
}

// sketch draws the sketch of the print format id, 40 × 34; a format
// without one gets the plain sheet.
export function sketch(id: string): SVGSVGElement {
    const name: SketchName = Object.hasOwn(SKETCHES, id) ? id as SketchName : 'sheet';
    const svg = drawing(SKETCHES[name], 40, 34, 'sketch');
    svg.dataset.sketch = name;
    return svg;
}

// emptyDoodle draws the empty gallery's doodle, 120 × 96.
export function emptyDoodle(): SVGSVGElement {
    return drawing(EMPTY_DOODLE, 120, 96, 'sketch doodle');
}
