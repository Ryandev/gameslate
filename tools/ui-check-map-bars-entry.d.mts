export function drawn(dir?: string): Promise<{
    bars: (v: {
        floors: boolean;
        floorCount?: number;
        stageHeight?: number;
        bosses: number;
        level: boolean;
        unvisited?: boolean;
        title?: string;
    }) => string;
    strip: () => string;
}>;
export function liveScript(): Promise<string>;
