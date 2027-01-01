export const DEMO_CLOSEUP_GAME_DIR: string;
export const DEMO_CLOSEUP_LAYER: string;
export interface DemoCloseUp {
    from: number;
    cells: Record<
        string,
        {
            box: [number, number, number, number];
            images: Array<{ id: string; width: number; height: number }>;
        }
    >;
}
export function demoCloseUp(root?: string): DemoCloseUp;
export function demoCloseUpFiles(closeUp?: DemoCloseUp): Map<string, Buffer>;
export function writeDemoCloseUps(gameId: string, mapsDir: string): void;
