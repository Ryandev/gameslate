import { z } from 'zod';

const HexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a colour is #rrggbb');

/** Heading fonts the app bundles (packages/web/public/fonts, OFL): a theme picks one by name. */
export const THEME_HEADING_FONTS = ['cinzel'] as const;

const IconId = z.string().min(1);

/** The app's panels, in the order of its tabs. */
export const PANEL_IDS = ['map', 'inventory', 'missions', 'reference', 'chat'] as const;

/** One entry per panel the app has: a theme may give each its own icon or title. */
const perPanel = <T extends z.ZodTypeAny>(value: T) =>
    z
        .object({ map: value, inventory: value, missions: value, reference: value, chat: value })
        .partial()
        .strict()
        .optional();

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
                /** the gold line round a trimmed frame, and a page's inner line */
                trim: HexColour,
                /** a 'page' frame's panel, top to bottom, and its rim */
                pageTop: HexColour,
                pageBottom: HexColour,
                pageRim: HexColour,
                /** lettering written straight on a page (a section's title): dark on light pages */
                pageInk: HexColour,
                /** a page's selection cursor, its corner brackets */
                cursor: HexColour,
                /** names picked out in a text box (items in a step's title) */
                highlight: HexColour,
                /** an item's slot, behind its picture: a lighter one for a game whose pictures are
                 * dark (sdk 0.4.7; a core on an older sdk refuses it). Unset, the surface. Set it
                 * with slotInk */
                slotBg: HexColour,
                /** an item's name or count written on its slot (dark on a light slotBg); a missing
                 * item's name is a mix of it into the slot (slotMutedInk). Unset, the ink */
                slotInk: HexColour,
                /** the rim round the item in use on a slot grid (THEME-10; a core on an older sdk
                 * refuses it). Unset, the accent. 3:1 against the slot and the card behind it, or
                 * `themeProblems` refuses it and the app draws the text colour (THEME-11) */
                equippedRim: HexColour,
            })
            .partial()
            .strict()
            /* THEME-08: one without the other is a light slot under the light ink, or dark ink on
             * the dark surface; refused at load, not only by the plugin's theme test */
            .superRefine((colors, ctx) => {
                if ((colors.slotBg === undefined) !== (colors.slotInk === undefined))
                    ctx.addIssue({
                        code: z.ZodIssueCode.custom,
                        message: 'slotBg and slotInk are set together',
                        path: [colors.slotBg === undefined ? 'slotBg' : 'slotInk'],
                    });
            })
            .optional(),
        /** an icon the plugin's asset code extracts from the player's files
         * (local-assets/<gameId>/icons/<logo>.<png|webp>): the game's logo, in the header bar */
        logo: IconId.optional(),
        /** titles and headings in one of the bundled display fonts */
        headingFont: z.enum(THEME_HEADING_FONTS).optional(),
        /** 'trimmed': cards and panels get a trim line inside their border, like a game menu's
         * windows (the trim colour, else the accent). 'page': sections are drawn as a game menu's
         * pages, a gradient (pageTop to pageBottom) in a rim, with the text on dark plates on them;
         * the map keeps its layout and takes only the colours. Unset, 'page': the default theme's */
        frame: z.enum(['plain', 'trimmed', 'page']).optional(),
        /** No longer read: every game has the one bar (logo, tabs, cog) since the maintainer's
         * 2026-12-09 review. Still accepted, so plugins built on sdk 0.4.1 keep loading. */
        nav: z.enum(['tabs', 'plates']).optional(),
        /** a name per panel tab, in our own words (a game's menu titles are its text,
         * data-licensing.md); a panel without one keeps the app's name for it */
        tabTitles: perPanel(z.string().min(1).max(24)),
        /** the game's own icons on the panel tabs: icon ids its asset code extracts, as `logo` */
        tabIcons: perPanel(IconId),
    })
    .strict();
export type PackTheme = z.infer<typeof PackThemeSchema>;
export type ThemeColour = keyof NonNullable<PackTheme['colors']>;
