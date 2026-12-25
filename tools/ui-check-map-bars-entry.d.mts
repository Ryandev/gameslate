export function drawn(): Promise<{
    bars: (v: { floors: boolean; bosses: number; level: boolean }) => string;
    strip: () => string;
}>;
export function liveScript(): Promise<string>;
