export interface OfferMeasure {
    inline: boolean;
    afterHead: boolean;
    headBottom: number | null;
    offerTop: number;
    offerBottom: number;
    offerLeft: number;
    offerRight: number;
    fieldTop: number | null;
    viewportWidth: number;
    bars: number;
    hasClose: boolean;
    closeOnScreen: boolean;
    closeReached: boolean;
    ground: string;
    ink: string;
    surface: string;
    buttons: Array<[number, number]>;
}
export interface BarMeasure {
    barColour: string;
    appBg: string;
}
type Expect = (label: string, ok: boolean, message: string) => void;
export const MIN_TOUCH_PX: number;
export const WCAG_AA_TEXT: number;
export function measureOffer(): OfferMeasure | null;
export function measureBar(): BarMeasure;
export function judgeBar(label: string, n: BarMeasure, expect: Expect): void;
export function judgeOffer(label: string, n: OfferMeasure, expect: Expect): void;
export function judgeMet(label: string, measured: OfferMeasure | null, expect: Expect): boolean;
