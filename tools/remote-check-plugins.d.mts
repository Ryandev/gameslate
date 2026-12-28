import type { RunArgs, RunnerLayout } from './remote-check-runner.mjs';

export const LOCAL_PLUGINS_ENV: 'GAMESLATE_LOCAL_PLUGINS';
export const MAX_PLUGINS_BYTES: number;
export interface SentPlugin {
    id: string;
    files: { path: string; base64: string }[];
}
export function parsePlugins(text: string): SentPlugin[];
export function pluginsEnv(
    layout: RunnerLayout,
    args: Pick<RunArgs, 'runId' | 'plugins'>,
): Record<string, string>;
export function stagePlugins(layout: RunnerLayout, args: Pick<RunArgs, 'runId' | 'plugins'>): void;
export function readAll(stream: NodeJS.ReadableStream, maxBytes?: number): Promise<string>;
