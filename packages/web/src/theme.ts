import {
    equippedRimColour,
    guard,
    slotMutedInk,
    type PackTheme,
    type ThemeColour,
} from '@mabelguide/sdk';
import { useEffect } from 'react';

/* the shell's CSS variables each theme colour sets (styles.css :root); the tints derived from
 * them (--accent-soft, --accent-border, --accent-text) follow by color-mix there */
const VARIABLES: Record<ThemeColour, readonly string[]> = {
    appBg: ['--app-bg'],
    panelBg: ['--panel-bg'],
    mapBg: ['--map-bg'],
    surface: ['--surface', '--input-bg'],
    surfaceSubtle: ['--surface-subtle'],
    border: ['--border', '--border-subtle'],
    borderStrong: ['--border-strong'],
    ink: ['--ink', '--ink-strong'],
    muted: ['--muted'],
    accent: ['--accent'],
    secondary: ['--secondary'],
    activeBg: ['--active-bg'],
    activeInk: ['--active-ink'],
    trim: ['--trim'],
    pageTop: ['--page-top'],
    pageBottom: ['--page-bottom'],
    pageRim: ['--page-rim'],
    pageInk: ['--page-ink'],
    cursor: ['--cursor'],
    highlight: ['--highlight'],
    /* a held slot and a missing one share the theme's slot colour: it is set for the pictures */
    slotBg: ['--slot-bg', '--slot-bg-subtle'],
    slotInk: ['--slot-ink', '--slot-ink-strong'],
    /* no variable of its own: the sdk chooses what is drawn (equippedRimColour, THEME-11) */
    equippedRim: [],
};

/* each bundled heading font's stack (public/fonts/fonts.css), with the shared serif behind it */
const HEADING_FONTS: Record<NonNullable<PackTheme['headingFont']>, string> = {
    cinzel: "'Cinzel', 'Newsreader', Georgia, serif",
};

const isThemeColour = (key: string): key is ThemeColour => key in VARIABLES;

/** The CSS variables a theme's colours set, as [name, value] pairs. */
export function themeVariables(colors: PackTheme['colors']): Array<[string, string]> {
    const vars = Object.entries(colors ?? {}).flatMap(([role, value]) =>
        isThemeColour(role) && value
            ? VARIABLES[role].map((name): [string, string] => [name, value])
            : [],
    );
    /* a missing item's greyed name, measured by the sdk's themeProblems (THEME-08) */
    if (colors?.slotBg && colors.slotInk)
        vars.push(['--slot-muted', slotMutedInk(colors.slotInk, colors.slotBg)]);
    return vars;
}

/** Every CSS variable a theme sets: its colours, and its heading font. */
export function themeStyle(theme: PackTheme | undefined): Array<[string, string]> {
    const vars = themeVariables(theme?.colors);
    const rim = theme && equippedRimColour(theme);
    if (rim) vars.push(['--equipped-rim', rim]);
    const font = theme?.headingFont;
    /* headings, and the section labels and chapter titles that keep the shared fonts otherwise */
    if (font) {
        for (const name of ['--font-heading', '--font-title', '--font-kicker'])
            vars.push([name, HEADING_FONTS[font]]);
    }
    return vars;
}

/** Puts the game's theme on the page (its variables, and its frame as `data-frame`) while it's
 * the game shown, and takes it off after. */
export function useApplyTheme(
    theme: PackTheme | undefined,
    root: HTMLElement = document.documentElement,
) {
    const key = JSON.stringify(theme ?? {});
    useEffect(() => {
        const vars = themeStyle(theme);
        for (const [name, value] of vars) root.style.setProperty(name, value);
        /* a game without a theme gets the default one: every game has the same pages */
        const frame = theme?.frame ?? 'page';
        if (frame !== 'plain') root.dataset['frame'] = frame;
        /* THEME-08: the slots' own colours, which what is drawn on a slot follows (styles.css) */
        if (theme?.colors?.slotBg) root.dataset['slots'] = 'own';
        return () => {
            for (const [name] of vars) root.style.removeProperty(name);
            delete root.dataset['frame'];
            delete root.dataset['slots'];
        };
        /* the theme's content, not the object's identity: a re-served pack is the same theme */
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, root]);
}

/** The page's `<meta name="theme-color">` (index.html), which colours the phone browser's bar. */
function themeColourMeta(doc: Document): HTMLMetaElement {
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    guard(meta !== null, 'index.html has no <meta name="theme-color">');
    return meta;
}

/**
 * Colours the browser's bar as the page behind it (THEME-09): the game's theme's background
 * while it sets one, and back to index.html's, the stock theme's `--app-bg`, after.
 */
export function useBarColour(theme: PackTheme | undefined, doc: Document = document) {
    const appBg = theme?.colors?.appBg;
    useEffect(() => {
        if (!appBg) return;
        const meta = themeColourMeta(doc);
        const stock = meta.content;
        meta.content = appBg;
        return () => {
            meta.content = stock;
        };
    }, [appBg, doc]);
}
