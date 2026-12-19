import type { ChildProcess, SpawnOptions } from 'node:child_process';

export interface PcTunnel {
    localPort: number;
    pid: number | undefined;
    pageUrl: string;
    wsUrl: string;
    close(): void;
}
export interface TunnelDeps {
    spawn(cmd: string, args: string[], options: SpawnOptions): ChildProcess;
    freePort(): Promise<number>;
    /** null when the daemon answers, else what came back instead */
    probe(pageUrl: string): Promise<string | null>;
    listensOn(pid: number | undefined, port: number): boolean;
    now(): number;
    sleep(ms: number): Promise<void>;
    /** the process the tunnel belongs to: its signals stop the tunnel, then are raised again */
    host: {
        pid: number;
        once(signal: NodeJS.Signals, listener: (signal: NodeJS.Signals) => void): unknown;
        off(signal: NodeJS.Signals, listener: (signal: NodeJS.Signals) => void): unknown;
        kill(pid: number, signal: NodeJS.Signals): unknown;
    };
}

export const TUNNEL_HOST: string;
export const TUNNEL_READY_MS: number;
export const PROBE_EVERY_MS: number;
export function tunnelArgs(target: string, localPort: number, remotePort: number): string[];
export function tunnelUrls(localPort: number): { pageUrl: string; wsUrl: string };
export function freePort(): Promise<number>;
export function daemonAnswers(pageUrl: string): Promise<string | null>;
export function listenerInode(tcpTable: string, port: number): string | undefined;
export function listensOn(pid: number | undefined, port: number): boolean;
export function openPcTunnel(
    where: { target: string; remotePort: number },
    deps?: TunnelDeps,
): Promise<PcTunnel>;
