import { z } from 'zod';
import { DREAMCAST_PAD } from './dreamcast.js';
import { GAMECUBE_PAD } from './gamecube.js';
import { N64_PAD } from './n64.js';
import { PS_PAD } from './ps.js';
import { SNES_PAD } from './snes.js';
import type { Pad } from './types.js';
import { XBOX_PAD } from './xbox.js';

export type { Pad, PadButton, PadGroup, PadHit, PadShape, PadShapeKind, PadSide } from './types.js';

/** The pads the core draws (PADREF-15): a console family's pad, never a game's. */
export const PAD_IDS = ['n64', 'ps', 'xbox', 'gamecube', 'dreamcast', 'snes'] as const;
export const PadIdSchema = z.enum(PAD_IDS);
export type PadId = z.infer<typeof PadIdSchema>;

export const PADS: Readonly<Record<PadId, Pad>> = {
    n64: N64_PAD,
    ps: PS_PAD,
    xbox: XBOX_PAD,
    gamecube: GAMECUBE_PAD,
    dreamcast: DREAMCAST_PAD,
    snes: SNES_PAD,
};

/** The ids a row's `buttons` may name on a pad: its buttons. */
export function padButtonIds(pad: PadId): string[] {
    return PADS[pad].buttons.map(b => b.id);
}
