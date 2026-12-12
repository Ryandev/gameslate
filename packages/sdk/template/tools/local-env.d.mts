export const LOCAL_ENV_FILE: string;
type Env = Record<string, string | undefined>;
export function findLocalEnv(name: string, env?: Env, file?: string): string | undefined;
export function requireLocalEnv(name: string, purpose: string, env?: Env, file?: string): string;
export function sshTargetHost(target: string): string;
