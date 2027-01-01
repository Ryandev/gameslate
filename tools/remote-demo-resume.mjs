/*
 * The laptop's side of a remote demo whose connection drops (REMOTE-36 to 42, docs/remote-check.md):
 * wait for the PC to answer, end the run that was cut off, read the PC's record of it, and start another
 * that goes on from it, each on a connection, a WebKit and a token of its own. What a cut-off run is
 * worth is not decided here: remote-check-resume.mjs says it, and the PC's runner holds to it.
 */
import { performance } from 'node:perf_hooks';
import {
    MOST_RESUMES,
    restartLines,
    wholeRecord,
    whyNotResumable,
} from './remote-check-resume.mjs';
import { SSH_FAILED } from './remote-check.mjs';

/* in all, over the whole demo */
export const NETWORK_WAIT_MS = 10 * 60_000;
export const ASK_EVERY_MS = 5_000;
/* the PC stops a run in seconds, then reads its screenshots and cleans up */
export const ENDING_WAIT_MS = 3 * 60_000;

const fail = reason => ({ passed: false, reason });

/**
 * The connection to the PC: `wait()` until it answers (false once NETWORK_WAIT_MS has gone in waiting,
 * over every call), and `ask(args)`, the runner's answer, asked again after a wait when ssh failed.
 */
export function linkTo({ ssh, repo, log, sleep, now = () => performance.now() }) {
    let left = NETWORK_WAIT_MS;
    const wait = async () => {
        while (left > 0) {
            const from = now();
            await sleep(ASK_EVERY_MS);
            const up = ssh(['prepare', repo], { stream: false }).status !== SSH_FAILED;
            left -= now() - from;
            if (up) {
                log('ui:demo: the gaming PC answers again');
                return true;
            }
        }
        return false;
    };
    const ask = async args => {
        let answer = ssh(args, { stream: false });
        while (answer.status === SSH_FAILED && (await wait()))
            answer = ssh(args, { stream: false });
        return answer;
    };
    return { wait, ask, sleep, now };
}

function parsed(text) {
    try {
        return JSON.parse(text);
    } catch {
        /* Reported: a record cut short is no record, which the caller fails on */
        return undefined;
    }
}

/**
 * Ends run `runId`, which the connection cut off, and reads what the PC recorded of it:
 * `{ kind: 'recorded', record }`, `{ kind: 'never-started' }`, `{ kind: 'unrecorded' }` (the PC went down
 * before it had a whole record, and the run is gone) or `{ kind: 'unknown', why }`.
 */
export async function endCutRun(link, runId) {
    const told = (await link.ask(['cancel', runId])).stdout.trim();
    if (told === 'marked') return { kind: 'never-started' };
    let halves = 0;
    for (const until = link.now() + ENDING_WAIT_MS; ;) {
        const answer = await link.ask(['result', runId]);
        if (answer.status === SSH_FAILED)
            return { kind: 'unknown', why: "the PC's record of it can't be read" };
        const record = answer.status === 0 ? parsed(answer.stdout) : undefined;
        /* one of an older runner has no sum: whyNotResumable names it */
        if (record && (record.restarts === undefined || wholeRecord(answer.stdout)))
            return { kind: 'recorded', record };
        /* read as it was being written, by an older runner: asked for once more */
        if (answer.status === 0) halves++;
        if (halves === 2 || (answer.status !== 0 && told === 'gone')) return { kind: 'unrecorded' };
        if (link.now() > until) return { kind: 'unknown', why: "the PC hasn't ended it yet" };
        await link.sleep(ASK_EVERY_MS);
    }
}

/**
 * The demo in as many runs as the connection makes of it, at most MOST_RESUMES after the first.
 * - `attempt(run, from)`: one run (`{ runId, token }`), going on from run `from`; `{ kind: 'ended', ran }`,
 *   `{ kind: 'failed', reason }`, or `{ kind: 'lost', why, started }`;
 * - `finish(run, ran)`: the verdict on a run that ended, `ran.status` its exit;
 * - `nextRun()`: another run's id and token.
 */
export async function throughDrops({ first, nextRun, attempt, finish, link, log }) {
    let run = first;
    let from;
    for (let resumes = 0; ; resumes++) {
        const got = await attempt(run, from);
        if (got.kind === 'failed') return fail(got.reason);
        if (got.kind === 'ended') return finish(run, got.ran);
        log(`ui:demo: ${got.why}: waiting for the gaming PC to answer`);
        if (!(await link.wait()))
            return fail(`${got.why}, and the PC did not answer in ${NETWORK_WAIT_MS / 60_000} min`);
        if (got.started) {
            const cut = await endCutRun(link, run.runId);
            if (cut.kind === 'unknown') return fail(`${got.why}, and ${cut.why}`);
            if (cut.kind === 'recorded') {
                /* it had ended with a pass, and only its last word was lost */
                if (cut.record.status === 0) return finish(run, { status: 0, why: 'exit 0' });
                const why = whyNotResumable(cut.record);
                if (why !== undefined) {
                    log(`ui:demo: not taken up again: ${why}`);
                    const status = cut.record.status ?? 1;
                    return finish(run, { status, why: `${got.why}, but ${why}` });
                }
            }
            /* unrecorded too: the PC finds no whole record and keeps nothing */
            if (cut.kind !== 'never-started') from = run.runId;
        }
        if (resumes === MOST_RESUMES)
            return fail(`${got.why}, after ${MOST_RESUMES} resumes: run it again`);
        run = nextRun();
        log(
            `ui:demo: going on in run ${run.runId}${from === undefined ? '' : `, from run ${from}`} (resume ${resumes + 1} of ${MOST_RESUMES})`,
        );
    }
}

/** Says, at the end of a demo that went on, what was started again and why, from the last run's record. */
export async function sayRestarts(link, runId, log) {
    const { status, stdout } = await link.ask(['result', runId]);
    const record = status === 0 ? parsed(stdout) : undefined;
    for (const line of restartLines(record ?? {})) log(`ui:demo: ${line}`);
}
