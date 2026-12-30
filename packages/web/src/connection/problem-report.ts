import type { MapNotDrawn, ProblemRecord, ProblemsResponse, ProblemView } from '@gameslate/sdk';
import { SOURCE_URL } from './version.js';

/*
 * The tester's problem report (docs/specs/reports.md): its text, built from the records the PC
 * made and the tester's own note, and the GitHub link that sends exactly that text. Nothing here
 * sends anything: the sheet opens the link or copies the text on the tester's tap.
 */

/** GameSlate's own tracker: a constant, never a plugin's link (REPORTS-02). */
export const ISSUE_URL = `${SOURCE_URL}/issues/new`;
/** GitHub refuses longer links; a longer report is offered as Copy only (REPORTS-03). */
export const MAX_LINK_CHARS = 8000;
/** the tester's note, kept short enough that a report fits a link */
export const MAX_NOTE_CHARS = 2000;

const PLUGIN_KINDS: Record<
    Extract<ProblemRecord, { source: 'plugin' }>['problem']['kind'],
    string
> = {
    threw: 'its code threw an error',
    'over-time': 'it ran past its time budget',
    'over-memory': 'it ran out of memory',
    'stack-overflow': 'its code recursed too deep',
    'over-read-budget': 'it read more game memory than it may',
    'refused-hook-call': 'GameSlate refused a call it made',
    'invalid-state': 'it sent a reading GameSlate refused',
    'invalid-views': 'it sent panel text GameSlate refused',
    'unparseable-output': 'it sent something that was not JSON',
    'oversized-output': 'it sent more than GameSlate takes',
};

const READER_REASONS: Record<Extract<ProblemRecord, { source: 'reader' }>['reason'], string> = {
    'no-plugin': 'no plugin reads it',
    'unreadable-file': "its file couldn't be read",
    'unverified-build': "its version isn't one a plugin checked",
    'image-refused': "its image isn't the one its plugin pins",
    'not-over-netcmd': "its console isn't read through RetroArch's network commands",
    'memory-not-found': "its memory wasn't found",
    'attach-failed': 'reading it through RetroArch failed',
};

const MAP_NOT_DRAWN: Record<MapNotDrawn, string> = {
    'no-context': 'the device gave no 3D graphics',
    'no-shader': "the device refused the Map's 3D program",
    'upload-refused': "the device refused the Map's picture",
    'gl-error': 'the device reported a graphics error',
    'contexts-lost': 'the device kept taking its 3D graphics back',
};

/** What went wrong, in words (REPORTS-06). */
export function problemWords(record: ProblemRecord): string {
    switch (record.source) {
        case 'plugin':
            return `Plugin ${record.plugin.id}: ${PLUGIN_KINDS[record.problem.kind]}`;
        case 'daemon':
            return record.kind === 'uncaught-exception'
                ? 'GameSlate on the PC stopped with an error'
                : 'GameSlate on the PC stopped on an unhandled error';
        case 'page':
            if (record.kind === 'map-not-drawn')
                return record.reason
                    ? `The Map couldn't be drawn: ${MAP_NOT_DRAWN[record.reason]}`
                    : "The Map couldn't be drawn";
            return record.kind === 'uncaught-error'
                ? 'This page hit an error'
                : 'This page hit an unhandled error';
        case 'reader':
            return `A game couldn't be read: ${READER_REASONS[record.reason]}`;
    }
}

/** Where it happened, in short, for Settings' list (REPORTS-06): the plugin and its game, or
 * the console; the places in code are the report's (problemPlace). */
export function problemWhere(record: ProblemRecord): string | null {
    switch (record.source) {
        case 'plugin':
            return record.problem.gameId === undefined
                ? record.plugin.id
                : `${record.plugin.id} · ${record.problem.gameId}`;
        case 'reader':
            return record.console ?? null;
        case 'daemon':
        case 'page':
            return null;
    }
}

/** Where it happened, as the record names it: ids, places in code. */
export function problemPlace(record: ProblemRecord): string {
    switch (record.source) {
        case 'plugin': {
            const p = record.problem;
            return [
                `${record.plugin.id} ${record.plugin.version} (contract ${record.plugin.sdkApi})`,
                p.gameId === undefined ? null : `game ${p.gameId}`,
                p.buildId === undefined ? null : `build ${p.buildId}`,
                p.hook === undefined ? null : `hook ${p.hook}`,
                p.path === undefined ? null : `at ${p.path}`,
                p.line === undefined ? null : `live.js line ${p.line}`,
            ]
                .filter(x => x !== null)
                .join(' · ');
        }
        case 'daemon':
            return record.frames.map(f => `${f.file} line ${f.line}`).join(' < ') || 'no place';
        case 'page':
            return record.at ? `${record.at.file} line ${record.at.line}` : 'no place';
        case 'reader':
            return record.console === undefined ? 'console unknown' : `console ${record.console}`;
    }
}

/* one line of the report: the fault, what, where, and for a core record its day and count */
function reportLine(view: ProblemView): string {
    const { record } = view;
    const fault = record.source === 'plugin' ? 'plugin' : 'core';
    const when =
        view.day === undefined
            ? ''
            : ` · last ${view.day}, ${view.count === 'several' ? 'several times' : 'once'}`;
    return `- fault: ${fault} · ${problemWords(record)} · ${problemPlace(record)}${when}`;
}

/* a fixed order by content, never by time (REPORTS-21) */
const orderKey = (view: ProblemView): string => reportLine(view);

/** The records that go in a report now: those still to report, ordered by content. */
export function reportable(problems: readonly ProblemView[]): ProblemView[] {
    return problems
        .filter(p => p.status === 'new')
        .sort((a, b) => (orderKey(a) < orderKey(b) ? -1 : orderKey(a) > orderKey(b) ? 1 : 0));
}

export interface Report {
    title: string;
    text: string;
    /** the records in it, to mark reported once it's opened or copied */
    ids: number[];
}

/** The report the sheet shows, byte for byte what Open and Copy send (REPORTS-01, 02, 04). */
export function buildReport(
    pc: ProblemsResponse | null,
    note: string,
    pageVersion: string,
): Report {
    const included = reportable(pc?.problems ?? []);
    const title = `Problem report from GameSlate ${pc?.coreVersion ?? pageVersion}`;
    const lines = [
        "**What happened** (the tester's words)",
        '',
        note.trim() === '' ? '(no note)' : note.trim(),
        '',
        '**GameSlate**',
        `- On the PC: ${pc ? `${pc.coreVersion}, ${pc.os}` : 'not reached'}`,
        `- This page: ${pageVersion}`,
        '',
        '**Problems GameSlate recorded** (made by GameSlate: kinds and places in its code, no error text)',
        /* a PC not reached is no records read, never "none" */
        ...(pc === null
            ? ["- not read: the PC wasn't reached"]
            : included.length === 0
              ? ['- none']
              : included.map(reportLine)),
    ];
    return { title, text: lines.join('\n') + '\n', ids: included.map(p => p.id) };
}

/** The new-issue link carrying the report, or null when it would be over GitHub's limit. */
export function issueLink(report: Report): string | null {
    const query = new URLSearchParams({ title: report.title, body: report.text });
    const url = `${ISSUE_URL}?${query.toString()}`;
    return url.length > MAX_LINK_CHARS ? null : url;
}
