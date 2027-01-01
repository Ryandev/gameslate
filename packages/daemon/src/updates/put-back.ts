import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

/*
 * A build that doesn't start after an update is put back by the launcher (docs/specs/updates.md,
 * UPDATES-21, 24, 25). Mabel.cmd marks a swapped-in build's first start with update/trial;
 * the new daemon removes it once it answers its own /healthz. A process that ends with the mark
 * still there is put back, and the launcher leaves update/put-back for the build before, which
 * records it. These names are written in Mabel.cmd too (put-back.test.ts holds them equal).
 */

export const TRIAL_FILE = 'trial';
export const PUT_BACK_FILE = 'put-back';
/** where the launcher moves a build that didn't start */
export const FAILED_DIR = 'failed';

/** a /healthz that doesn't answer is asked again after this, while the daemon runs */
export const ASK_AGAIN_MS = 5 * 1000;
/** one question's room: a loaded laptop answers late, and the next question follows anyway */
export const HEALTH_TIMEOUT_MS = 30 * 1000;

export type HealthAnswer = { ok: true } | { ok: false; why: string };

export interface ConfirmStartOptions {
    updateDir: string;
    /** asks this daemon's own /healthz */
    ask: () => Promise<HealthAnswer>;
    wait: (ms: number) => Promise<void>;
    log: (line: string) => void;
}

/** Whether this start is an update's first and isn't confirmed yet: if Mabel ends now, whatever its
 * status, the launcher puts the build before it back (UPDATES-21). */
export const isOnTrial = (updateDir: string): boolean =>
    fs.existsSync(path.join(updateDir, TRIAL_FILE));

/** What `confirmStart` did: no trial to confirm, or the mark removed. */
export type StartConfirmation = 'no-trial' | 'confirmed';

const isMissing = (e: unknown): boolean => e instanceof Error && 'code' in e && e.code === 'ENOENT';

/** Removes update/trial once this daemon answers its own /healthz (UPDATES-24). */
export async function confirmStart(opts: ConfirmStartOptions): Promise<StartConfirmation> {
    const trial = path.join(opts.updateDir, TRIAL_FILE);
    if (!fs.existsSync(trial)) return 'no-trial';
    /* each new reason is said once: an early refusal, then a 403, says both */
    let said = '';
    for (;;) {
        const answer = await opts.ask();
        if (answer.ok) break;
        if (answer.why !== said)
            opts.log(
                `[updates] this update's first start isn't confirmed yet: /healthz didn't answer (${answer.why}); asking again every ${ASK_AGAIN_MS / 1000} s`,
            );
        said = answer.why;
        await opts.wait(ASK_AGAIN_MS);
    }
    return removeTrial(trial, opts);
}

/* a mark left would put this working build back when it stops: tried again while it runs */
async function removeTrial(trial: string, opts: ConfirmStartOptions): Promise<StartConfirmation> {
    let refused = false;
    for (;;) {
        try {
            fs.rmSync(trial);
            break;
        } catch (e) {
            /* Recovered: a missing trial file means it is confirmed; otherwise it is logged once
             * and retried until removed */
            if (isMissing(e)) {
                opts.log('[updates] update\\trial was already gone: nothing to confirm');
                return 'confirmed';
            }
            if (!refused)
                opts.log(
                    `[updates] update\\trial couldn't be removed, tried again every ${ASK_AGAIN_MS / 1000} s; until it goes, Mabel will put the build before it back when it stops (${String(e)})`,
                );
            refused = true;
            await opts.wait(ASK_AGAIN_MS);
        }
    }
    opts.log("[updates] this update's first start is confirmed");
    return 'confirmed';
}

/** A GET of this daemon's /healthz on 127.0.0.1: answered when it's 200. */
export function askHealth(port: number, timeoutMs = HEALTH_TIMEOUT_MS): Promise<HealthAnswer> {
    return new Promise(resolve => {
        const req = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: timeoutMs });
        req.on('response', res => {
            res.resume();
            resolve(
                res.statusCode === 200
                    ? { ok: true }
                    : { ok: false, why: `HTTP ${String(res.statusCode)}` },
            );
        });
        req.on('timeout', () => req.destroy(new Error(`no answer in ${timeoutMs / 1000} s`)));
        req.on('error', e => resolve({ ok: false, why: e.message }));
    });
}

/** Whether the launcher put a build back before this start (UPDATES-25). */
export const wasPutBack = (updateDir: string): boolean =>
    fs.existsSync(path.join(updateDir, PUT_BACK_FILE));

/** At each start, once the record holds any put back: the launcher's note, then the build that
 * didn't start. Neither failure stops the start: a note left is recorded again at the next
 * start, and a build left is removed then (the launcher writes neither while a daemon runs). */
export function clearPutBack(updateDir: string, log: (line: string) => void): void {
    try {
        fs.rmSync(path.join(updateDir, PUT_BACK_FILE));
    } catch (e) {
        /* Recovered: a missing put-back file is already cleared; any other failure is logged and
         * the next start records it again */
        if (!isMissing(e)) {
            log(
                `[updates] update\\put-back couldn't be removed; the next start records it again: ${String(e)}`,
            );
            return;
        }
    }
    try {
        fs.rmSync(path.join(updateDir, FAILED_DIR), { recursive: true, force: true });
    } catch (e) {
        /* Recovered: a failed removal is logged and a later start tries again; a stale folder
         * does not stop startup */
        log(
            `[updates] update\\failed couldn't be removed yet; a later start tries again: ${String(e)}`,
        );
    }
}
