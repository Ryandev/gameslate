/*
 * A controller drawn as data (PADREF-15): our own drawings, each outline traced
 * from a source named in THIRD_PARTY_NOTICES.md, no logo and no maker's
 * name or colours (PADREF-11). Units are 400 across; `viewBox` is the box to draw them in. The
 * drawing component is the web's; the core holds only what it needs.
 */

/** What a shape is for: the web gives each kind its fill and stroke. */
export type PadShapeKind = 'outline' | 'inner' | 'hidden' | 'line' | 'solid' | 'letter' | 'decor';

export interface PadShape {
    kind: PadShapeKind;
    tag: 'path' | 'circle' | 'rect' | 'text';
    attrs: Readonly<Record<string, string | number>>;
    /** the letter a `text` shape draws */
    text?: string;
}

/** A tap area: a circle, or a rectangle. */
export type PadHit =
    { cx: number; cy: number; r: number } | { x: number; y: number; w: number; h: number };

export type PadSide = 'left' | 'right' | 'top' | 'bottom';

export interface PadButton {
    /** what a row's `buttons` names */
    id: string;
    /** the label drawn at the end of the line ("D-pad", not "directional pad") */
    name: string;
    /** where the line starts */
    x: number;
    y: number;
    /** the side of the pad its label is on: shoulder buttons are `top`, above the pad */
    side: PadSide;
    /** the line's points from the button to the edge of the drawing; the label follows the last */
    route: ReadonlyArray<readonly [number, number]>;
    hit: PadHit;
    /** `behind` is drawn under the body (shoulders), `underneath` is dashed and said so (the N64's Z) */
    layer: 'front' | 'behind' | 'underneath';
    /** which way a top label's text runs from its line */
    align?: 'left' | 'right';
    /** buttons too close for a tap each share one tap area: the group's */
    group?: string;
    shapes: readonly PadShape[];
}

export interface PadGroup {
    id: string;
    name: string;
    hit: PadHit;
    mark: PadShape;
}

export interface Pad {
    id: string;
    height: number;
    viewBox: string;
    body: string;
    decor: readonly PadShape[];
    groups: readonly PadGroup[];
    buttons: readonly PadButton[];
}
