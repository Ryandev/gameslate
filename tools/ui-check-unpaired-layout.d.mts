export interface Box {
    left: number;
    right: number;
    top: number;
    bottom: number;
}
export interface CardMeasure {
    width: number;
    height: number;
    page: Box;
    card: Box;
    centred: Box[];
    left: number;
    right: number;
    scrollsSideways: boolean;
    taller: boolean;
    topAtStart: number;
    bottomAtEnd: number;
}
export interface FormMeasure {
    hint: Box;
    boxes: Box[];
    shown: string;
    marked: number[];
    field: Box;
    fieldTextPx: number;
    fieldOpacity: number;
    go: Box;
    goInk: string;
    goGround: string;
    help: Box;
}
export interface PhraseMeasure {
    held: string[];
    broken: string[];
}
type Expect = (label: string, ok: boolean, message: string) => void;
export const MIN_TOUCH_PX: number;
export const MIN_FIELD_TEXT_PX: number;
export const WCAG_AA_TEXT: number;
export const MIN_HELP_GAP_PX: number;
export function measureCard(): CardMeasure | null;
export function measureForm(): FormMeasure;
export function measurePhrases(asked: { phrases: string[]; narrowest: number }): PhraseMeasure;
export function judgeCard(label: string, n: CardMeasure, expect: Expect): void;
export function judgeForm(label: string, n: FormMeasure, expect: Expect): void;
export function judgePhrases(
    label: string,
    phrases: string[],
    n: PhraseMeasure,
    expect: Expect,
): void;
