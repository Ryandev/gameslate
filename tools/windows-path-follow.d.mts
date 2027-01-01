export interface PluginNow {
    id: string;
    version: string;
    /** what this Mabel's newer pin asks for that wasn't accepted yet */
    pinAsks: string[];
    waiting: { version: string; automatic: boolean } | null;
}
export function firstCheck(seen: {
    before: { id: string; version: string }[];
    after: PluginNow[];
    pins: Record<string, string>;
}): {
    arrived: string[];
    stayed: string[];
    wrong: string[];
    needYes: string[];
    newerWaits: string[];
};
export function dueAfterADay(
    plugins: Pick<PluginNow, 'id' | 'waiting'>[],
): { id: string; version: string }[];
export function asIfOff<Installed extends { plugins: object }, Checks extends object>(
    saved: { installed: Installed; checks: Checks },
    byMs: number,
): { installed: Installed; checks: Checks };
