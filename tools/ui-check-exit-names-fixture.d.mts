export interface FixtureSpot {
    id: string;
    label: string;
    x: number;
    z: number;
}
export interface FixtureGate extends FixtureSpot {
    place: string;
}
export const GATE_PLACES: string[];
export function terminaFixture(
    w: number,
    h: number,
): { gates: FixtureGate[]; holes: FixtureSpot[]; enemies: FixtureSpot[] };
