import { z } from 'zod';

const HexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a colour is #rrggbb');

/** Heading fonts the app bundles (packages/web/public/fonts, OFL): a theme picks one by name. */
export const THEME_HEADING_FONTS = ['cinzel'] as const;

const IconId = z.string().min(1);

/**
 * A game's look in the app: colours for the shell's own roles, and its logo. Each colour is
 * optional (a pack sets the ones it changes); the app derives the tints (an accent's soft
 * background, its border) from them, so a pack can't set a pair that clash.
 */
export const PackThemeSchema = z
    .object({
        colors: z
            .object({
                /** the page behind every panel */
                appBg: HexColour,
                panelBg: HexColour,
                mapBg: HexColour,
                /** cards and inputs */
                surface: HexColour,
                surfaceSubtle: HexColour,
                border: HexColour,
                borderStrong: HexColour,
                ink: HexColour,
                muted: HexColour,
                /** buttons, links, the current tab's marks */
                accent: HexColour,
                /** done and held: ticks, a done step */
                secondary: HexColour,
                /** the current tab */
                activeBg: HexColour,
                activeInk: HexColour,
                /** the gold line round a trimmed frame */
                trim: HexColour,
            })
            .partial()
            .strict()
            .optional(),
        /** an icon the plugin's asset code extracts from the player's files
         * (local-assets/<gameId>/icons/<logo>.webp): the game's logo, in the header bar */
        logo: IconId.optional(),
        /** titles and headings in one of the bundled display fonts */
        headingFont: z.enum(THEME_HEADING_FONTS).optional(),
        /** 'trimmed': cards and panels get a trim line inside their border, like a game menu's
         * windows (the trim colour, else the accent) */
        frame: z.enum(['plain', 'trimmed']).optional(),
        /** the game's own icons on the panel tabs: icon ids its asset code extracts, as `logo` */
        tabIcons: z
            .object({
                map: IconId,
                inventory: IconId,
                missions: IconId,
                reference: IconId,
                chat: IconId,
            })
            .partial()
            .strict()
            .optional(),
    })
    .strict();
export type PackTheme = z.infer<typeof PackThemeSchema>;
export type ThemeColour = keyof NonNullable<PackTheme['colors']>;
