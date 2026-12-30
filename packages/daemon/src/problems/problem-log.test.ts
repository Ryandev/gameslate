import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProblemsResponseSchema, type ProblemRecord } from '@mabelguide/sdk';
import { KEPT_IN_ALL, KEPT_PER_SOURCE, PLACES_PER_SOURCE, ProblemLog } from './problem-log.js';

const tmpFile = () =>
    path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-problems-')), 'problems.json');

const pluginRecord = (line: number, version = '1.0.0', id = 'demo'): ProblemRecord => ({
    source: 'plugin',
    plugin: { id, version, sdkApi: 5 },
    problem: { kind: 'threw', gameId: 'g', line },
});
const pageRecord = (line: number): ProblemRecord => ({
    source: 'page',
    kind: 'uncaught-error',
    at: { file: 'packages/web/src/App.tsx', line },
});

function newLog(file = tmpFile(), day = { value: '2026-12-17' }, coreVersion = '2.3.0') {
    const writes: string[] = [];
    const said: string[] = [];
    const log = new ProblemLog({
        file,
        coreVersion,
        log: line => said.push(line),
        today: () => day.value,
        write: (f, text) => {
            writes.push(text);
            fs.writeFileSync(f, text);
        },
    });
    return { log, writes, file, day, said };
}

/* what a report would take now: the records still to report (problem-report.ts `reportable`) */
const reportableIds = (log: ProblemLog) =>
    log
        .views()
        .filter(v => v.status === 'new')
        .map(v => v.id);

describe('ProblemLog', () => {
    it('REPORTS-13: 10 distinct failures of one plugin leave 3 reportable, decided as they are written', () => {
        const { log } = newLog();
        for (let i = 1; i <= 10; i++) log.add(pluginRecord(i));
        expect(PLACES_PER_SOURCE).toBe(3);
        const first = reportableIds(log);
        expect(first).toHaveLength(3);
        expect(log.views().filter(v => v.status === 'over-cap')).toHaveLength(7);
        /* the mark for the first report is lost: the second report still holds the same 3 */
        expect(reportableIds(log)).toEqual(first);
        log.markReported(first);
        expect(reportableIds(log)).toEqual([]);
    });

    it("REPORTS-13: the cap is the plugin's, whatever version it mints, and lasts across restarts", () => {
        const { log, file } = newLog();
        log.add(pluginRecord(1, '1.0.0'));
        log.add(pluginRecord(2, '1.0.1'));
        log.add(pluginRecord(3, '1.0.2'));
        log.add(pluginRecord(4, '1.0.3'));
        const again = newLog(file).log;
        again.add(pluginRecord(5, '1.0.4'));
        expect(reportableIds(again)).toHaveLength(3);
        /* another plugin and the page have caps of their own */
        again.add(pluginRecord(1, '1.0.0', 'other'));
        again.add(pageRecord(1));
        expect(reportableIds(again)).toHaveLength(5);
    });

    it('REPORTS-13: marking reports only records still to report, and an unknown id changes nothing', () => {
        const { log, writes } = newLog();
        for (let i = 1; i <= 4; i++) log.add(pluginRecord(i));
        const before = writes.length;
        const overCap = log.views().find(v => v.status === 'over-cap')?.id ?? 0;
        log.markReported([overCap, 999]);
        expect(writes.length).toBe(before);
        expect(log.views().filter(v => v.status === 'reported')).toHaveLength(0);
    });

    it("REPORTS-08, REPORTS-14: a plugin's record has no day and no count; a core record's day and once or several", () => {
        const { log, day } = newLog();
        log.add(pluginRecord(1));
        log.add(pluginRecord(1));
        log.add(pageRecord(1));
        const views = () => log.views();
        const plugin = views().find(v => v.record.source === 'plugin');
        expect(plugin).not.toHaveProperty('day');
        expect(plugin).not.toHaveProperty('count');
        expect(views().find(v => v.record.source === 'page')).toMatchObject({
            day: '2026-12-17',
            count: 'once',
        });
        day.value = '2026-12-18';
        log.add(pageRecord(1));
        log.add(pageRecord(1));
        expect(views().find(v => v.record.source === 'page')).toMatchObject({
            day: '2026-12-18',
            count: 'several',
        });
    });

    it('REPORTS-15: writes the file only when what it holds changes, not once a failure', () => {
        const { log, writes, day } = newLog();
        log.add(pluginRecord(1));
        log.add(pluginRecord(1));
        expect(writes).toHaveLength(2);
        for (let i = 0; i < 50; i++) log.add(pluginRecord(1));
        expect(writes).toHaveLength(2);
        day.value = '2026-12-18';
        log.add(pluginRecord(1));
        expect(writes).toHaveLength(3);
    });

    it('REPORTS-15: keeps 10 records a source, dropping past-the-cap ones first, never one to report', () => {
        const { log } = newLog();
        for (let i = 1; i <= 15; i++) log.add(pluginRecord(i));
        const views = log.views();
        expect(KEPT_PER_SOURCE).toBe(10);
        expect(views).toHaveLength(10);
        expect(views.filter(v => v.status === 'new')).toHaveLength(3);
        /* the oldest past the cap went first */
        const lines = views.flatMap(v =>
            v.record.source === 'plugin' ? [v.record.problem.line] : [],
        );
        expect(lines).not.toContain(4);
        expect(lines).toContain(15);
    });

    it('REPORTS-15: keeps 100 in all, and dropping never frees a place under the cap', () => {
        const { log } = newLog();
        for (let p = 0; p < 15; p++)
            for (let i = 1; i <= 10; i++) log.add(pluginRecord(i, '1.0.0', `p${p}`));
        expect(KEPT_IN_ALL).toBe(100);
        expect(log.views()).toHaveLength(100);
        /* p0's past-the-cap records were dropped; a new failure of p0 is still past the cap */
        log.add(pluginRecord(77, '1.0.0', 'p0'));
        const p0 = log
            .views()
            .filter(v => v.record.source === 'plugin' && v.record.plugin.id === 'p0');
        expect(p0.filter(v => v.status === 'new')).toHaveLength(3);
        expect(
            p0.find(v => v.record.source === 'plugin' && v.record.problem.line === 77)?.status,
        ).toBe('over-cap');
    });

    it('REPORTS-15: past 100 in all the oldest still to report goes too, so the page takes the list', () => {
        const { log } = newLog();
        for (let p = 0; p < 40; p++)
            for (let i = 1; i <= 3; i++) log.add(pluginRecord(i, '1.0.0', `p${p}`));
        const views = log.views();
        expect(views).toHaveLength(100);
        expect(views.every(v => v.status === 'new')).toBe(true);
        /* the first plugins' went first, and their places stay taken */
        const ids = (p: string) =>
            views.filter(v => v.record.source === 'plugin' && v.record.plugin.id === p);
        expect(ids('p0')).toEqual([]);
        expect(ids('p39')).toHaveLength(3);
        /* a later failure of p0 is past its cap (and, in a full log, the first to go) */
        log.add(pluginRecord(9, '1.0.0', 'p0'));
        expect(log.views().filter(v => v.status === 'new')).toHaveLength(100);
        expect(
            log.views().some(v => v.record.source === 'plugin' && v.record.plugin.id === 'p0'),
        ).toBe(false);
        expect(() =>
            ProblemsResponseSchema.parse({
                coreVersion: '2.3.0',
                os: 'linux x64',
                problems: log.views(),
            }),
        ).not.toThrow();
    });

    it('REPORTS-15: drops a record past the cap before a reported one', () => {
        const { log } = newLog();
        for (let i = 1; i <= 3; i++) log.add(pluginRecord(i));
        log.markReported(log.views().map(v => v.id));
        for (let i = 4; i <= 11; i++) log.add(pluginRecord(i));
        const lines = log
            .views()
            .flatMap(v => (v.record.source === 'plugin' ? [v.record.problem.line] : []));
        expect(lines).toHaveLength(10);
        expect(lines).toEqual(expect.arrayContaining([1, 2, 3]));
        expect(lines).not.toContain(4);
    });

    it('REPORTS-06: lists the records newest first', () => {
        const { log } = newLog();
        log.add(pageRecord(1));
        log.add(pluginRecord(1));
        log.add(pageRecord(2));
        expect(
            log
                .views()
                .map(v => (v.record.source === 'page' ? `page ${v.record.at?.line}` : 'plugin')),
        ).toEqual(['page 2', 'plugin', 'page 1']);
    });

    it('REPORTS-13: the same record under a later core version takes a place under it', () => {
        const file = tmpFile();
        const old = newLog(file, undefined, '2.3.0').log;
        for (let i = 1; i <= 4; i++) old.add(pluginRecord(i));
        const later = newLog(file, undefined, '2.4.0').log;
        later.add(pluginRecord(4));
        expect(later.views().filter(v => v.status === 'new')).toHaveLength(4);
    });

    it("REPORTS-15: a log file this core can't read is kept, and nothing is recorded or written", () => {
        const file = tmpFile();
        fs.writeFileSync(file, '{"nextId": "not a number"');
        const { log, writes, said } = newLog(file);
        log.add(pluginRecord(1));
        log.markReported([1]);
        expect(log.unreadable).toBe(true);
        expect(log.views()).toEqual([]);
        expect(writes).toEqual([]);
        expect(fs.readFileSync(file, 'utf8')).toBe('{"nextId": "not a number"');
        expect(said.join('\n')).toContain("can't be read");
        /* no file yet is a first run, not an unreadable one */
        expect(newLog().log.unreadable).toBe(false);
    });

    it("REPORTS-15: a write that fails is said as the core's, and the record is kept in memory", () => {
        const said: string[] = [];
        const log = new ProblemLog({
            file: tmpFile(),
            coreVersion: '2.3.0',
            log: line => said.push(line),
            write: () => {
                throw new Error('ENOSPC: no space left on device');
            },
        });
        expect(() => log.add(pluginRecord(1))).not.toThrow();
        expect(log.views()).toHaveLength(1);
        expect(said).toEqual([expect.stringContaining('ENOSPC')]);
    });

    it('REPORTS-15: writes the file whole, through a temporary file', () => {
        const file = tmpFile();
        const log = new ProblemLog({ file, coreVersion: '2.3.0', log: () => {} });
        log.add(pageRecord(3));
        expect(fs.readdirSync(path.dirname(file))).toEqual(['problems.json']);
        expect(new ProblemLog({ file, coreVersion: '2.3.0', log: () => {} }).views()).toHaveLength(
            1,
        );
    });

    it("REPORTS-25: says a record's id in the list, the same for it again, and null when it records nothing", () => {
        const { log, day } = newLog();
        expect(log.add(pageRecord(1))).toBe(1);
        const first = log.add(pluginRecord(7));
        expect(first).toBe(2);
        expect(log.add(pluginRecord(7))).toBe(first);
        expect(log.add(pluginRecord(7))).toBe(first);
        day.value = '2026-12-18';
        expect(log.add(pluginRecord(7))).toBe(first);
        expect(log.idOf(pluginRecord(7))).toBe(first);
        expect(log.idOf(pluginRecord(8))).toBeNull();
        const file = tmpFile();
        fs.writeFileSync(file, '{"nextId": "not a number"');
        const unreadable = newLog(file).log;
        expect(unreadable.add(pluginRecord(7))).toBeNull();
        expect(unreadable.idOf(pluginRecord(7))).toBeNull();
    });

    it('REPORTS-07: refuses a record with text in it', () => {
        const { log } = newLog();
        expect(() =>
            log.add({ ...pageRecord(1), message: 'C:\\Users\\tester' } as unknown as ProblemRecord),
        ).toThrow();
    });
});

describe("a plugin's own words, kept beside the records (REPORTS-26)", () => {
    const CANARY = 'CANARY-9e2c-SteamTicket';

    it('REPORTS-26: kept in memory, plain, the latest for each record; never in the views or the file', () => {
        const { log, writes, file } = newLog();
        log.add(pluginRecord(1), `first ${CANARY}`);
        /* the same record again: its latest words, with a bidi override and a line break gone */
        log.add(pluginRecord(1), `latest‮ ${CANARY}\n\tat decode`);
        log.add(pluginRecord(2));
        const [two, one] = log.views();
        expect(log.messages()).toEqual([{ id: one?.id, text: `latest ${CANARY} at decode` }]);
        expect(two?.id).not.toBe(one?.id);
        expect(JSON.stringify(log.views())).not.toContain('CANARY');
        expect(writes.join('\n')).not.toContain('CANARY');
        expect(fs.readFileSync(file, 'utf8')).not.toContain('CANARY');
        /* a restart forgets them: the PC's log still has them */
        expect(new ProblemLog({ file, coreVersion: '2.3.0', log: () => {} }).messages()).toEqual(
            [],
        );
    });

    it("REPORTS-26: a core record with words is refused, and a dropped record's words go with it", () => {
        const { log } = newLog();
        expect(() => log.add(pageRecord(1), CANARY)).toThrow(/page record/);
        expect(log.views()).toEqual([]);
        expect(log.messages()).toEqual([]);
        for (let i = 1; i <= KEPT_PER_SOURCE + 5; i++) log.add(pluginRecord(i), `said ${i}`);
        const kept = new Set(log.views().map(v => v.id));
        expect(log.messages()).toHaveLength(KEPT_PER_SOURCE);
        expect(log.messages().every(m => kept.has(m.id))).toBe(true);
    });
});
