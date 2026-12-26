export type IdFiles = Map<string, string>;
export interface RemoteRef {
    ref: string;
    name: string;
    date: string;
}
export interface Collision {
    id: string;
    refs: string[];
}
export function idsIn(text: string): string[];
export function parseGrep(output: string, labelOf?: (ref: string) => string): Map<string, IdFiles>;
export function worktreeIds(root: string): IdFiles;
export function remoteRefs(root: string): RemoteRef[];
export function refsBySpecTree(root: string, refs: readonly RemoteRef[]): Map<string, RemoteRef[]>;
export function remoteIds(
    root: string,
    refs: readonly RemoteRef[],
    perGrep?: number,
): Map<string, IdFiles>;
export function nextIds(prefix: string, count: number, sources: Iterable<IdFiles>): string[];
export function collisions(
    mine: IdFiles,
    base: IdFiles,
    byRef: Map<string, IdFiles>,
    skip?: readonly string[],
): Collision[];
export function freshness(root: string, refs: readonly RemoteRef[], now?: number): string[];
export function gather(root: string): {
    refs: RemoteRef[];
    byRef: Map<string, IdFiles>;
    mine: IdFiles;
    base: IdFiles;
};
