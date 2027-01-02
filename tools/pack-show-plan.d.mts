export const SHOW_LEVELS: readonly string[];
export const SHOW_TABS: readonly string[];
export const SCREENS: Record<string, { width: number; height: number }>;

export interface ShowOptions {
    plugin: string;
    states: string;
    maps: string;
    tabs: string[];
    level: string;
    out: string;
    data: string | undefined;
    engine: 'webkit' | 'chromium';
}
export type Bad = { kind: 'bad'; problems: string[] };

export function parseArgs(argv: readonly string[]): { kind: 'ok'; options: ShowOptions } | Bad;
export function slugOf(label: string): string;

export interface ShownState {
    label: string;
    slug: string;
    frame: {
        type: 'bridge:state';
        gameId: string;
        stateSchemaVersion: 1;
        capabilities: string[];
        state: Record<string, unknown>;
    };
}
export function parseStatesFile(
    text: string,
): { kind: 'ok'; gameId: string; states: ShownState[] } | Bad;

export function playerFolders(
    home: string,
    env: Record<string, string | undefined>,
    platform?: string,
): string[];
export function dataFolderProblem(
    dir: string,
    folders: readonly string[],
    options?: { realpath?: (place: string) => string | undefined; platform?: string },
): string | undefined;
export function absoluteOptions(options: ShowOptions, cwd: string): ShowOptions;
export function folderProblems(input: {
    options: { out: string; data: string | undefined };
    home: string;
    env: Record<string, string | undefined>;
    platform: string;
    realpath: (place: string) => string | undefined;
    entriesOf: (dir: string) => readonly string[] | undefined;
}): string[];
export function notEmptyProblem(
    dir: string,
    entries: readonly string[] | undefined,
): string | undefined;

export interface Sheet {
    gameId: string;
    level: string;
    screen: string;
    screenSize: { width: number; height: number };
    file: string;
    picture: { width: number; height: number };
    margin: number;
    gap: number;
    titleHeight: number;
    labelHeight: number;
    tabHeight: number;
    width: number;
    height: number;
    columns: { tab: string; x: number }[];
    rows: { label: string; y: number }[];
    cells: { row: number; column: number; label: string; tab: string; x: number; y: number }[];
}
export type SheetPicture = { kind: 'picture'; url: string } | { kind: 'note'; text: string };
export interface MapsManifest {
    id: string;
    name: string;
    version: string;
    assets?: { sha256: string };
    wasm?: { file: string; sha256: string }[];
}
export interface BuildRecord {
    schemaVersion: 1;
    builtAt: string;
    builtWith: { pluginId: string; name: string; version: string; sha256: string };
}
export function buildRecordFor(
    manifest: MapsManifest,
    builtAt: string,
): { kind: 'record'; record: BuildRecord } | { kind: 'none' };
export function sheetPlan(input: {
    gameId: string;
    level: string;
    tabs: readonly string[];
    labels: readonly string[];
}): Sheet[];
export function sheetHtml(sheet: Sheet, pictures: readonly SheetPicture[]): string;
