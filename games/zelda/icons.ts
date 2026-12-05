import type { PinRule } from '@gameslate/sdk';

/* Map pin icons shared by the Zelda packs; icons come from the PC's local-assets extraction. */
export const ZELDA_ICON_RULES: PinRule[] = [
    { id: 'icon_owl', match: { label: 'Owl Statue' }, icon: 'owl_statue' },
    { id: 'icon_skulltula', match: { labelContains: 'Skulltula' }, icon: 'gold_skulltula' },
    { id: 'icon_heart_piece', match: { labelContains: 'Piece of Heart' }, icon: 'heart_piece' },
    { id: 'icon_boss', match: { kind: 'objective', labelContains: 'Boss' }, icon: 'boss_skull' },
];
