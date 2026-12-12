/*
 * Settings that belong to one machine (the gaming PC's address, where local inputs were
 * extracted) come from the environment or from the git-ignored `.env.local` at the repo root,
 * never from defaults in tracked files. `.env.local.example` lists them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const LOCAL_ENV_FILE = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '.env.local',
);

/** The value of `name` from the environment, else from `file`; undefined when neither has it. */
export function findLocalEnv(name, env = process.env, file = LOCAL_ENV_FILE) {
    if (env[name]) return env[name];
    /* `.env.local` is optional: the variable may come from the environment instead. */
    if (!fs.existsSync(file)) return undefined;
    return parseEnv(fs.readFileSync(file, 'utf8'))[name] || undefined;
}

/** Like `findLocalEnv`, but throws, naming what the value is for: there is no default. */
export function requireLocalEnv(name, purpose, env = process.env, file = LOCAL_ENV_FILE) {
    const value = findLocalEnv(name, env, file);
    if (value === undefined) {
        throw new Error(
            `${name} is not set (${purpose}). Set it in the environment or in .env.local ` +
                '(copy .env.local.example).',
        );
    }
    return value;
}

/** The host part of an ssh target (`gamer@pc.local` → `pc.local`). */
export const sshTargetHost = target => target.slice(target.lastIndexOf('@') + 1);
