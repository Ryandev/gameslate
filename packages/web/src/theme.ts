import type { PackTheme, ThemeColour } from '@gameslate/sdk';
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
};

const isThemeColour = (key: string): key is ThemeColour => key in VARIABLES;

/** The CSS variables a theme's colours set, as [name, value] pairs. */
export function themeVariables(colors: PackTheme['colors']): Array<[string, string]> {
    return Object.entries(colors ?? {}).flatMap(([role, value]) =>
        isThemeColour(role) && value
            ? VARIABLES[role].map((name): [string, string] => [name, value])
            : [],
    );
}

/** Puts the game's colours on the page while it's the game shown, and takes them off after. */
export function useApplyTheme(
    colors: PackTheme['colors'],
    root: HTMLElement = document.documentElement,
) {
    const key = JSON.stringify(colors ?? {});
    useEffect(() => {
        const vars = themeVariables(colors);
        for (const [name, value] of vars) root.style.setProperty(name, value);
        return () => {
            for (const [name] of vars) root.style.removeProperty(name);
        };
        /* the colours' content, not the object's identity: a re-served pack is the same theme */
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, root]);
}
