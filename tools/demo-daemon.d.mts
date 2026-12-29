import type { ChildProcess } from 'node:child_process';

export function portPicker(env?: Record<string, string | undefined>): () => Promise<number>;
export function demoPort(): Promise<number>;
export function startDemo(game: string, port: number, session?: string): Promise<ChildProcess>;
export function stopDemo(child: ChildProcess, port: number): Promise<void>;
