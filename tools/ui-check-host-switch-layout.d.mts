export interface OfferButton {
    words: string;
    top: number;
    bottom: number;
    width: number;
    height: number;
    wordsInside: boolean;
    ground: string;
    ink: string;
}
export interface OfferMeasure {
    afterHead: boolean;
    headBottom: number | null;
    offerTop: number;
    offerBottom: number;
    offerLeft: number;
    offerRight: number;
    fieldTop: number | null;
    viewportWidth: number;
    ground: string;
    ink: string;
    surface: string;
    accent: string;
    buttons: OfferButton[];
}
export interface BarMeasure {
    barColour: string;
    appBg: string;
}
type Expect = (label: string, ok: boolean, message: string) => void;
export const MIN_TOUCH_PX: number;
export const WCAG_AA_TEXT: number;
export const LOOK_LIMIT_MS: number;
export function measureOffer(): OfferMeasure | null;
export function measureBar(): BarMeasure;
export function judgeBar(label: string, n: BarMeasure, expect: Expect): void;
export function judgeOffer(label: string, n: OfferMeasure & { name: string }, expect: Expect): void;
export function judgeMet(label: string, measured: OfferMeasure | null, expect: Expect): boolean;
