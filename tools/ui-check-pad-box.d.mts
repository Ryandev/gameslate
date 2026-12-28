export interface BoxInk {
    px: number;
    fg: string;
    bg: string;
}
export interface BoxMeasure {
    chips: (BoxInk & { text: string | null })[];
    words: BoxInk[];
    arrows: number;
    columns: { name: string; gap: number; spills: boolean; over: boolean }[];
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
    letter?: number[] | null;
    outline?: number[] | null;
    shoulder?: boolean;
    capitals?: number | null;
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

export function measureLines(): {
    name: string;
    long: boolean;
    alone: number;
    count: number;
    plusFirst: boolean;
    plusLast: boolean;
}[];
export function linesProblems(lines: ReturnType<typeof measureLines>): string[];

export function measureLabels(): {
    lit: boolean;
    weight: number;
    pill: boolean;
    outerFrame: boolean;
    innerFrame: boolean;
}[];
export function labelProblems(labels: ReturnType<typeof measureLabels>): string[];

export function boxInView(): boolean;

export function measureCentres(): { id: string; off: number }[];
export function centreProblems(centres: ReturnType<typeof measureCentres>): string[];

export function centreCountProblems(
    isPlayStation: boolean,
    centres: ReturnType<typeof measureCentres>,
): string[];
export function measureLineEnds(): { key: string; gap: number }[];
export function lineEndProblems(ends: ReturnType<typeof measureLineEnds>): string[];
