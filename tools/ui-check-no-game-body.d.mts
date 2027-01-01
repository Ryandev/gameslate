export interface BodyMeasure {
    pcOs: string | null;
    title: string | null;
    others: number;
    connectCards: number;
    questions: number;
    open: number;
    pressed: string | null;
    launchLines: number;
}

export interface SettleDeps {
    pcOs: string | null;
    /** resolves once the questions are drawn, or a timeout */
    waitFor: (what: 'questions') => Promise<void>;
    sleep: (ms: number) => Promise<void>;
    measure: (pcOs: string | null) => Promise<BodyMeasure>;
}

export const SETUP_QUESTION: string;
export function settledBody(deps: SettleDeps): Promise<BodyMeasure>;
export function readBody(page: unknown): Promise<BodyMeasure>;
export function bodyProblem(measure: BodyMeasure): string | null;
