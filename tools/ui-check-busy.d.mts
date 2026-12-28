export interface CogBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
    w: number;
    h: number;
}
export interface CogMeasure {
    cog: CogBox;
    border: { left: number; top: number };
    gear: CogBox | null;
    bar: CogBox | null;
    fill: { w: number; colour: string } | null;
    fillImage: string;
    animation: string;
    unknown: boolean;
    badge: CogBox | null;
    gearColour: string;
    background: string;
    borderColour: string;
    open: boolean;
    others: Array<CogBox | null>;
}
type Expect = (ok: boolean, message: string) => void;
export const SIZES: number[];
export function madeUpJob(counted: boolean): Record<string, unknown>;
export function measureCog(): CogMeasure | null;
export function judgeIdle(at: string, m: CogMeasure, expect: Expect): void;
export function judgeBusy(at: string, idle: CogMeasure, m: CogMeasure, expect: Expect): void;
export function judgeUnknown(at: string, m: CogMeasure, reduced: boolean, expect: Expect): void;
export function checkBusy(
    page: unknown,
    game: string,
    expect: (game: string, ok: boolean, message: string) => void,
): Promise<void>;

/** Shows the page a made-up job; the function it returns takes the job off, once no answer is on its way. */
export function holdJob(page: unknown, job: { current: unknown }): Promise<() => Promise<void>>;
