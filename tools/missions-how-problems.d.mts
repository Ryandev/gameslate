interface HowMeasure {
    directions: number;
    showHow: number;
    unseen: number;
}

export interface TouchProbe {
    drawn: number;
    missed: number;
}

export const TOUCH_PX: number;
export function howProblems(measured: {
    closed: HowMeasure;
    opened: HowMeasure;
    /** the steps the check's own walkthrough draws after the Next one */
    laterSteps: number;
}): string[];
export function probeTouch(el: {
    getBoundingClientRect(): { left: number; top: number; width: number; height: number };
    contains(node: unknown): boolean;
}): TouchProbe;
export function tapProblems(probe: TouchProbe): string[];
