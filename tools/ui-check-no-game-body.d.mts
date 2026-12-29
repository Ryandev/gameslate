export interface BodyMeasure {
    pcOs: string | null;
    others: number;
    connectCards: number;
    launchLines: number;
    steps: number;
}

export interface SettleDeps {
    pcOs: string | null;
    /** resolves once the steps are drawn, or (line) once the launch line is, or a timeout */
    waitFor: (what: 'steps' | 'line') => Promise<void>;
    sleep: (ms: number) => Promise<void>;
    measure: (pcOs: string | null) => Promise<BodyMeasure>;
}

export function settledBody(deps: SettleDeps): Promise<BodyMeasure>;
export function readBody(page: unknown): Promise<BodyMeasure>;
export function bodyProblem(measure: BodyMeasure): string | null;
