export function drawn(): Promise<{
    bars: (v: {
        floors: boolean;
        bosses: number;
        level: boolean;
        unvisited?: boolean;
        title?: string;
    }) => string;
    strip: () => string;
}>;
export function liveScript(): Promise<string>;
