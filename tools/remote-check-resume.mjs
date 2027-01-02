/*
 * When a remote demo cut off by a lost connection may go on in another run, and what then counts as a
 * pass (REMOTE-36 to 42, docs/remote-check.md). Every rule is here, so that a failed run can't come out
 * as a passed one by a road nobody looked at:
 *
 *   whyNotResumable   a run goes on only when the lost connection ended it and no check really failed;
 *   resumeFrom        and only as the same thing: tree, commits, job and plugin builds, by a record that
 *                     is whole; with none, nothing is kept and every part runs again;
 *   judgeParts        a demo that exited 0 passed only when every part has a whole pass, and a part
 *                     kept from the run before is one the runner gave, on the same build.
 *
 * The demo writes what happened (tools/demo-progress.mjs, read by readProgress) and the runner keeps it in the run's record
 * (`result <run>`). The laptop reads that record with whyNotResumable too, but the PC decides: it
 * reads its own record of the run before, never the laptop's word for it. No node_modules on the PC:
 * checked by hand, not zod.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { LAPTOP_CLOSED } from './remote-check-group.mjs';

export const MOST_RESUMES = 2;
/* tools/demo-progress.mjs's name for it: the runner's files are copied alone */
export const KEPT_ENV = 'MABEL_DEMO_KEPT';

/** What says which unreleased builds a run was sent; undefined for a demo on the pins. */
export const sumOfSent = plugins =>
    plugins === undefined
        ? undefined
        : createHash('sha256').update(JSON.stringify(plugins)).digest('hex');

/* what a process ended by SIGHUP or SIGTERM leaves; the demo's own exits are 0 and 1 */
const STOPPED = [129, 143];

/* whether the lost connection, and nothing of the demo's or the runner's, ended a run's demo */
function wasCutOff({ ended }, last) {
    if (last.ended === 'lease' || last.ended === LAPTOP_CLOSED) return true;
    /* the PC shutting down stops the demo and its connection at once, before the runner does */
    return last.ended === undefined && ended === 'closed' && STOPPED.includes(last.status);
}

/** Why the demo of `record` can't go on in another run, or undefined when it can. */
export function whyNotResumable(record) {
    if (record.restarts === undefined)
        return "the PC's runner is from before a cut-off demo could go on: run yarn runner:setup, then the demo again";
    if (record.status === 0) return 'it passed';
    const failed = record.progress?.failed ?? [];
    if (failed.length > 0) return `it had failed: ${failed.map(f => f.line).join('; ')}`;
    if (record.broke !== undefined) return `it had failed: ${record.broke}`;
    const last = record.attempts[record.attempts.length - 1];
    if (last === undefined)
        return ['lease', 'closed'].includes(record.ended)
            ? undefined
            : 'it had failed before its demo began';
    /* it ended by itself: only failures that were the lost WebKit's explain that */
    return wasCutOff(record, last) || (record.progress?.setAside ?? []).length > 0
        ? undefined
        : 'it had ended by itself, not for the connection';
}

const sumOf = record => createHash('sha256').update(JSON.stringify(record)).digest('hex');

/** A record's text, with a sum of itself: a PC that went down as it was written shows (`wholeRecord`). */
export const sealed = record => JSON.stringify({ ...record, sum: sumOf(record) });

/** The record in `text`, or undefined when there is none or it isn't as it was written. */
export function wholeRecord(text) {
    let read;
    try {
        read = JSON.parse(text ?? 'null');
    } catch {
        /* Recovered: half a record is no record, so nothing of its run is kept */
        return undefined;
    }
    const { sum, ...record } = read ?? {};
    return sum === sumOf(record) ? record : undefined;
}

/* the parts a run leaves passed: its demo's own list, or, cut off before its demo began, what it was given */
const passedIn = record =>
    record.progress === undefined
        ? (record.kept ?? {})
        : {
              build: record.progress.build,
              passed: record.progress.passed.map(({ name, reach, checks }) => ({
                  name,
                  reach,
                  checks,
              })),
          };

/* what run `runId` leaves to be done again, and why, for the next run's record */
function restartOf(runId, record) {
    const { started = [], setAside = [] } = record.progress ?? {};
    const passed = (passedIn(record).passed ?? []).map(p => p.name);
    return {
        run: runId,
        why: record.ended === 'lease' ? 'lease' : 'closed',
        again: started.filter(name => !passed.includes(name)),
        setAside,
    };
}

/**
 * What `args`' run takes over from run `args.from`, by the PC's own record of it: `{ kept, restarts }`;
 * or why it may not, as a string. `record` is that record's text. With no whole record nothing can be
 * shown to have passed: nothing is kept, and the whole demo runs again.
 */
export function resumeFrom(args, record) {
    const was = wholeRecord(record);
    if (was === undefined)
        return {
            kept: {},
            restarts: [{ run: args.from, why: 'unrecorded', again: [], setAside: [] }],
        };
    const why = whyNotResumable(was);
    if (why !== undefined) return why;
    if (was.restarts.length >= MOST_RESUMES)
        return `it had been taken up again ${MOST_RESUMES} times already`;
    for (const [what, value] of Object.entries(sameThing(args)))
        if (was[what] !== value) return `its ${what} is not this run's`;
    return { kept: passedIn(was), restarts: [...was.restarts, restartOf(args.from, was)] };
}

/** What must be the same in a run and the one that takes it up, for the record. */
export const sameThing = ({ repo, base, commit, tree, job, plugins }) => ({
    ...{ repo, base, commit, job },
    /* the record's own "tree" is the one checked, which a run cut off early never got to */
    treeSent: tree,
    sent: sumOfSent(plugins),
});

/** What the demo step is told: the parts it may keep (none in a first run). */
export const keptEnv = ({ kept }) => ({ [KEPT_ENV]: JSON.stringify(kept ?? {}) });

/**
 * Why a demo that exited 0 has not passed, or undefined when it has. A demo that wrote no progress is
 * a tree from before this: it ran every part itself, so a first run of it is believed.
 */
export function judgeParts({ kept, restarts = [] }, progress) {
    const given = (kept?.passed ?? []).map(p => p.name);
    if (progress === undefined)
        return restarts.length === 0 ? undefined : "it doesn't say which parts it ran";
    const passed = progress.passed.map(p => p.name);
    const missing = progress.parts.filter(name => !passed.includes(name));
    if (progress.parts.length === 0 || missing.length > 0)
        return `no whole pass of ${missing.join(', ') || 'any part'}`;
    const failures = [...progress.failed, ...progress.setAside];
    if (failures.length > 0) return `it wrote down a failure: ${failures[0].line}`;
    const taken = progress.passed.filter(p => p.kept === true).map(p => p.name);
    const notGiven = taken.filter(name => !given.includes(name));
    if (notGiven.length > 0) return `it kept ${notGiven.join(', ')}, which had not passed before`;
    if (taken.length > 0 && progress.build !== kept.build)
        return `it kept ${taken.join(', ')} from another build`;
    return undefined;
}

/** The screenshots of the run taken up, under this run's: the kept parts take none again. */
export function takeShots(layout, args) {
    if (!fs.existsSync(layout.shots(args.from))) return;
    fs.cpSync(layout.shots(args.from), layout.shots(args.runId), { recursive: true });
}

const listed = failures =>
    failures.map(f => `  ${f.part ?? 'no part'}: ${f.line.replace(/\s+/g, ' ')}`);

const CUT_OFF_BY = {
    lease: 'the PC heard nothing from the laptop for 90 s',
    closed: 'the connection closed',
};

function restartLine({ run, why, again }) {
    if (why === 'unrecorded')
        return `run ${run} was cut off, and the PC has no whole record of it: no part was kept, all ran again`;
    /* none half-way: nothing had begun, or each part begun had passed and was kept */
    const parts =
        again.length === 0 ? 'no part was under way' : `started again: ${again.join(', ')}`;
    return `run ${run} was cut off (${CUT_OFF_BY[why]}); ${parts}`;
}

/** The lines that say what was started again and why, for a run's last words. */
export function restartLines({ restarts = [], progress }) {
    const lines = restarts.flatMap(({ setAside, ...restart }) => [
        restartLine(restart),
        ...(setAside.length === 0
            ? []
            : [
                  "failures set aside, as the laptop's WebKit had gone or the run was being stopped:",
              ]),
        ...listed(setAside),
    ]);
    return progress?.rebuilt === true
        ? [
              ...lines,
              "the second build isn't the same as the first: no part was kept, all ran again",
          ]
        : lines;
}

/**
 * What `result <run>` answers: the run, its job, the tree it checked, how it ended, and for a demo
 * the lock its stamp holds, the screenshots kept and the unreleased builds it ran over. The laptop stamps only a demo of its tree.
 * A demo's also holds what a run that takes it up needs (remote-check-resume.mjs).
 */
export function resultRecord(args, result) {
    const { status, tree, attempts, demo, shots, ended, builds, progress, broke } = result;
    const demos =
        args.job !== 'check'
            ? {
                  ...sameThing(args),
                  kept: args.kept,
                  restarts: args.restarts ?? [],
                  progress,
                  broke,
              }
            : {};
    return sealed({
        ...demos,
        run: args.runId,
        job: args.job,
        tree,
        status,
        ended,
        attempts: attempts.map(({ status, signal, ended, pausedMs }) => ({
            status,
            signal,
            ended,
            pausedMs,
        })),
        demo,
        shots,
        builds,
    });
}

/**
 * Takes over from run `args.from` (nothing in a first run), by `record`, the PC's text of it, into `args`:
 * what may be kept, what was started again, its pictures; or why it may not.
 */
export function takeUp(layout, args, record) {
    if (args.from === undefined) return undefined;
    const taken = resumeFrom(args, record);
    if (typeof taken === 'string') return taken;
    args.kept = taken.kept;
    args.restarts = taken.restarts;
    if ((taken.kept.passed ?? []).length > 0) takeShots(layout, args);
    return undefined;
}

/** Writes a run's record so that a PC going down leaves the whole of it or none. */
export function writeRecord(file, text) {
    const part = `${file}.part`;
    fs.rmSync(part, { force: true });
    const fd = fs.openSync(part, 'wx', 0o600);
    try {
        fs.writeFileSync(fd, text);
        fs.fsyncSync(fd);
    } finally {
        fs.closeSync(fd);
    }
    fs.renameSync(part, file);
}
