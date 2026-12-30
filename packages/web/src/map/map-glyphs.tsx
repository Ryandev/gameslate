import type { MapLandmark, PinCategory, PinGlyph } from '@mabelguide/sdk';
import type { ReactElement } from 'react';
import { isBossPin } from './bossPins.js';

/*
 * Small map glyphs for pins that have no extracted token image: what kind of thing it is at a
 * glance. A pack picks a glyph per pin category (by these generic names); kinds the UI knows
 * (enemies, NPCs, start, exit) have their own.
 */

/** The sdk lists the glyphs (PIN_GLYPHS) so a pack can't name one this file doesn't draw. */
export type GlyphId = PinGlyph;

/** Which ring a token gets: red enemies, blue inventory, green NPCs, neutral places and
 * mechanisms (doors, switches), gold secrets. A pin's tint (a key colour) overrides it. */
export type PinRole = 'enemy' | 'boss' | 'npc' | 'item' | 'place' | 'secret' | 'mechanism';

const P = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
} as const;

export const GLYPH_SHAPES: Record<GlyphId, ReactElement> = {
    key: (
        <g {...P}>
            <circle cx="8" cy="12" r="4" />
            <path d="M12 12h9M18 12v3M21 12v2" />
        </g>
    ),
    weapon: (
        <g {...P}>
            <path d="M3 9h15l3 2v2H9l-2 5H4l1-5H3z" />
        </g>
    ),
    health: (
        <g {...P}>
            <path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" />
        </g>
    ),
    armor: (
        <g {...P}>
            <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
        </g>
    ),
    ammo: (
        <g {...P}>
            <path d="M6 20V9l2-4 2 4v11zM14 20V9l2-4 2 4v11z" />
        </g>
    ),
    powerup: (
        <g {...P}>
            <circle cx="12" cy="12" r="7" />
            <path d="M9 10a3 3 0 0 1 3-2" />
        </g>
    ),
    bonus: (
        <g {...P}>
            <path d="M12 7v10M7 12h10" />
        </g>
    ),
    secret: (
        <g {...P}>
            <path d="M9 9a3 3 0 1 1 4 2.8c-.7.3-1 .9-1 1.7V15" />
            <path d="M12 18.5v.5" />
        </g>
    ),
    enemy: (
        <g {...P}>
            <path d="M5 11a7 7 0 0 1 14 0c0 2.5-1.3 4-3 5v3H8v-3c-1.7-1-3-2.5-3-5z" />
            <path d="M9 11h.01M15 11h.01M11 15h2" />
        </g>
    ),
    npc: (
        <g {...P}>
            <circle cx="12" cy="8" r="3.5" />
            <path d="M5 20c1-4 4-6 7-6s6 2 7 6" />
        </g>
    ),
    start: (
        <g {...P}>
            <path d="M6 21V4M6 4h11l-2 4 2 4H6" />
        </g>
    ),
    exit: (
        <g {...P}>
            <path d="M6 20V4h10v16M3 20h18M13 12h.01" />
        </g>
    ),
    door: (
        <g {...P}>
            <path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M3 21h18M9 7h6v14H9z" />
        </g>
    ),
    switch: (
        <g {...P}>
            <path d="M6 15h12v5H6zM12 15l4-9" />
            <circle cx="16.5" cy="5" r="1.8" />
        </g>
    ),
    item: (
        <g {...P}>
            <path d="M4 9h16v11H4zM4 9l2-4h12l2 4M10 13h4" />
        </g>
    ),
};

export function MapGlyph({ id, size = 13 }: { id: GlyphId; size?: number }) {
    return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
            {GLYPH_SHAPES[id]}
        </svg>
    );
}

/** A pin's glyph and ring: its kind first (enemies, NPCs, places), then its category's glyph. */
const MECHANISMS = new Set<GlyphId>(['door', 'switch']);
const roleOf = (glyph: GlyphId): PinRole =>
    glyph === 'secret' ? 'secret' : MECHANISMS.has(glyph) ? 'mechanism' : 'item';

export function glyphFor(
    lm: MapLandmark,
    kind: string,
    categories: readonly PinCategory[],
): { glyph: GlyphId; role: PinRole } | null {
    /* a boss's pin is a skull whatever icon its category names (MAP-364) */
    if (isBossPin(lm) && categories.some(c => c.id === lm.category)) {
        return { glyph: 'enemy', role: 'boss' };
    }
    if (kind === 'enemy') return { glyph: 'enemy', role: 'enemy' };
    if (kind === 'npc') return { glyph: 'npc', role: 'npc' };
    if (kind === 'entry') return { glyph: 'start', role: 'place' };
    if (kind === 'exit') return { glyph: 'exit', role: 'place' };
    const category = categories.find(c => c.id === lm.category);
    if (category) {
        const glyph = category.icon ?? 'item';
        return { glyph, role: roleOf(glyph) };
    }
    return null;
}
