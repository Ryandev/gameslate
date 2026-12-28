export interface Gate {
    name: string;
    expects: string;
    named: boolean;
    z: number;
    zOver: number | null;
    opened: string | null;
}
export interface Termina {
    gates: Gate[];
    holes: { total: number; named: number };
    enemies: number;
}
export const GATES_EXPECTED: number;
export const HOLES_EXPECTED: number;
export const ENEMIES_EXPECTED: number;
export function exitProblems(label: string, m: Termina): string[];
