export interface BodyMeasure {
    pcOs: string | null;
    others: number;
    connectCards: number;
    launchLines: number;
    steps: number;
}

export function readBody(page: unknown): Promise<BodyMeasure>;
export function bodyProblem(measure: BodyMeasure): string | null;
