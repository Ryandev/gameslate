/*
 * How Hybrid's lines look (MAP-213, MAP-242): a light line over a thin dark edge, both widths in
 * screen pixels, whether drawn as SVG strokes or, for the walls of a plan with heights, by the card.
 */
export const HYBRID_LINE_PX = 1.4;
/* the heaviest a line gets: about what the Outline draws a wall at; a plan's 3-wide backing line is no bolder */
export const HYBRID_LINE_MAX_PX = 1.5;
export const HYBRID_EDGE_PX = 3.4;
/* the card's walls: the same inks as the CSS variables' defaults below */
export const HYBRID_INK_HEX = '#f4f7fb';
export const HYBRID_EDGE_HEX = '#080c14';
export const HYBRID_EDGE_ALPHA = 0.85;
