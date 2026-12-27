interface HowMeasure {
    directions: number;
    showHow: number;
    unseen: number;
}

export const LATER_STEPS_UNSEEN: number;
export function howProblems(measured: { closed: HowMeasure; opened: HowMeasure }): string[];
