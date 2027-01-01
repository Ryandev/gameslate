import type { PackTheme } from './theme-schema.js';

/** Heading fonts the app bundles (packages/web/public/fonts, OFL): a theme picks one by name. */
export const THEME_HEADING_FONTS = ['cinzel'] as const;

/** The app's panels, in the order of its tabs. */
export const PANEL_IDS = ['map', 'inventory', 'missions', 'reference', 'chat'] as const;
export type ThemeColour = keyof NonNullable<PackTheme['colors']>;
