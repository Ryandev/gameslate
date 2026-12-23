import type { Browser, BrowserType } from 'playwright';

export const WEBKIT_SOCKET_ENV: 'GAMESLATE_DEMO_WEBKIT_SOCKET';
export const WEBKIT_PATH_ENV: 'GAMESLATE_DEMO_WEBKIT_PATH';
export function relayToSocket(socketPath: string): Promise<{ port: number; close(): void }>;
export function launchWebkit(
    webkit: Pick<BrowserType, 'launch' | 'connect'>,
    env?: NodeJS.ProcessEnv,
): Promise<Browser>;
