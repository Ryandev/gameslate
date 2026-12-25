export interface BoxInk {
    px: number;
    fg: string;
    bg: string;
}
export interface BoxMeasure {
    chips: (BoxInk & { text: string | null })[];
    words: BoxInk[];
    arrows: number;
    cells: (string | null)[];
    shoulders: Shoulder[];
    right: number;
    viewport: number;
    scrolls: boolean;
    html: string;
}
export function measureBox(): BoxMeasure | null;
export function boxProblems(m: BoxMeasure): string[];
export interface GlyphMeasure {
    vb: number[];
    bb: number[];
}
export function measureGlyphs(): GlyphMeasure[];
export function glyphProblems(glyphs: GlyphMeasure[]): string[];
export interface Shoulder {
    id: string;
    index: number;
    opacity: number;
    edgeFill?: string;
    fillStroke?: string;
}
export function shoulderProblems(shoulders: Shoulder[]): string[];
