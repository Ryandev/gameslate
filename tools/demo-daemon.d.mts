import type { ChildProcess } from 'node:child_process';

export function demoPorts(count: number): Promise<number[]>;
export function demoPort(): Promise<number>;
export function startDemo(game: string, port: number): Promise<ChildProcess>;
export function stopDemo(child: ChildProcess, port: number): Promise<void>;
