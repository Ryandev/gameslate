/** Types for copyright-sweep.mjs, for its tests. */
export interface SweepHit {
    name: string;
    why: string;
    size: number;
    where: 'now' | 'history';
    oid: string;
}
export interface Sweep {
    files: number;
    hits: SweepHit[];
}
export function reasonToLook(name: string, bytes: Buffer): string | undefined;
export function sweepRepo(repo: string): Promise<Sweep>;
export function sweepFolder(folder: string): Sweep;
export function render(target: string, sweep: Sweep): string;
