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
