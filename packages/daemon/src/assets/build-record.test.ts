import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    aliveElsewhere,
    assetCodeHash,
    lastRunOf,
    readMapsBuilt,
    recordRun,
    recordStarted,
    type AssetCode,
} from './build-record.js';

let dir = '';
beforeEach(() => {
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-record-')), 'g');
});

const at = (iso: string) => new Date(iso);
const GOOD = '2026-12-06T14:02:00.000Z';
const LATER = '2026-12-06T15:00:00.000Z';

const code = (version: string, hashChar: string): AssetCode => ({
    pluginId: 'plugin-a',
    name: 'Plugin A',
    version,
    sha256: hashChar.repeat(64),
});
const OLD = code('0.5.11', 'a');
const NEW = code('0.7.0', 'b');
/* a release that left its asset code alone */
const SAME_CODE = code('0.7.1', 'b');
const CURRENT = { state: 'current' } as const;
const WHOLE = { outcome: 'done', replacedAll: true } as const;

/* manifest.json is rewritten by every run, cancelled and failed ones too: its time read "Maps
 * built" for a cancelled first build, and moved to a failed run's time over a good build's */
describe('recordRun and readMapsBuilt', () => {
    it('reads none with no folder, or before a first run', () => {
        expect(readMapsBuilt(dir, NEW)).toEqual({ state: 'none' });
        fs.mkdirSync(dir);
        expect(readMapsBuilt(dir, NEW)).toEqual({ state: 'none' });
    });

    it('reads none, and a failed last build, after a failed first run (SETTINGS-140)', () => {
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
        recordRun(dir, { outcome: 'failed', built: 3, replacedAll: true }, NEW, at(GOOD));
        expect(readMapsBuilt(dir, NEW)).toStrictEqual({ state: 'none', lastBuildFailed: true });
    });

    it('reads none after a cancelled first run, which is not a failure (SETTINGS-140)', () => {
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
        recordRun(dir, { outcome: 'cancelled', built: 3, replacedAll: true }, NEW, at(GOOD));
        expect(readMapsBuilt(dir, NEW)).toStrictEqual({ state: 'none' });
    });

    it("keeps a good build's time after a failed run, and says it failed (SETTINGS-140)", () => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, NEW, at(GOOD));
        recordRun(dir, { outcome: 'failed', built: 2, replacedAll: true }, NEW, at(LATER));
        expect(readMapsBuilt(dir, NEW)).toStrictEqual({
            state: 'built',
            at: GOOD,
            code: CURRENT,
            lastBuildFailed: true,
        });
    });

    it("keeps a good build's time after a cancelled run, with no failure said", () => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, NEW, at(GOOD));
        recordRun(dir, { outcome: 'cancelled', built: 2, replacedAll: true }, NEW, at(LATER));
        expect(readMapsBuilt(dir, NEW)).toStrictEqual({ state: 'built', at: GOOD, code: CURRENT });
    });

    it('stops saying the last build failed once a newer run starts or succeeds (SETTINGS-140)', () => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, NEW, at(GOOD));
        recordRun(dir, { outcome: 'failed', built: 0, replacedAll: false }, NEW, at(LATER));
        recordStarted(dir, NEW, at(LATER));
        expect(readMapsBuilt(dir, NEW)).toStrictEqual({ state: 'built', at: GOOD, code: CURRENT });
        recordRun(dir, { ...WHOLE, built: 1 }, NEW, at(LATER));
        expect(readMapsBuilt(dir, NEW)).toStrictEqual({ state: 'built', at: LATER, code: CURRENT });
    });

    it('moves the time for a run that built something, not for one that found all up to date', () => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, NEW, at(GOOD));
        recordRun(dir, { ...WHOLE, built: 0 }, NEW, at(LATER));
        expect(readMapsBuilt(dir, NEW)).toEqual({ state: 'built', at: GOOD, code: CURRENT });
        recordRun(dir, { ...WHOLE, built: 1 }, NEW, at(LATER));
        expect(readMapsBuilt(dir, NEW)).toEqual({ state: 'built', at: LATER, code: CURRENT });
    });

    it('records an all-up-to-date run when no earlier whole run was recorded', () => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 0 }, NEW, at(GOOD));
        expect(readMapsBuilt(dir, NEW)).toEqual({ state: 'built', at: GOOD, code: CURRENT });
    });

    it('leaves a build from before runs were recorded unknown, not "not built"', () => {
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
        expect(readMapsBuilt(dir, NEW)).toEqual({
            state: 'unknown',
            reason: 'built before build times were recorded',
            code: { state: 'older', builtWith: null },
        });
    });

    it('leaves it unknown, with the reason, when the folder or the record cannot be read', () => {
        fs.writeFileSync(dir, 'not a folder');
        expect(readMapsBuilt(dir, NEW)).toMatchObject({
            state: 'unknown',
            reason: expect.stringContaining('ENOTDIR'),
        });
        fs.rmSync(dir);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, '.last-build.json'), '{"schemaVersion": 9}');
        expect(readMapsBuilt(dir, NEW)).toMatchObject({ state: 'unknown' });
    });
});

describe('which asset code built the maps', () => {
    it('SETTINGS-45: names the version that built them when the installed asset code is another', () => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, OLD, at(GOOD));
        expect(readMapsBuilt(dir, NEW)).toEqual({
            state: 'built',
            at: GOOD,
            code: {
                state: 'older',
                builtWith: { pluginId: 'plugin-a', name: 'Plugin A', version: '0.5.11' },
            },
        });
    });

    it('SETTINGS-45: compares by the code, so a release that left its asset code alone is current', () => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, NEW, at(GOOD));
        expect(readMapsBuilt(dir, SAME_CODE)).toMatchObject({ code: CURRENT });
    });

    it('SETTINGS-45: reads a record from before this was kept as older, never current', () => {
        fs.mkdirSync(dir);
        fs.writeFileSync(
            path.join(dir, '.last-build.json'),
            JSON.stringify({ schemaVersion: 1, builtAt: GOOD }),
        );
        expect(readMapsBuilt(dir, NEW)).toEqual({
            state: 'built',
            at: GOOD,
            code: { state: 'older', builtWith: null },
        });
    });

    it('SETTINGS-45: reads a build from before runs were recorded as older', () => {
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
        expect(readMapsBuilt(dir, NEW)).toMatchObject({
            code: { state: 'older', builtWith: null },
        });
    });

    it("SETTINGS-45: says nothing of the code when the record can't be read, and never current", () => {
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, '.last-build.json'), '{"schemaVersion": 1, "builtAt": 3}');
        expect(readMapsBuilt(dir, NEW)).toMatchObject({ state: 'unknown', code: null });
        fs.writeFileSync(path.join(dir, '.last-build.json'), 'not json');
        expect(readMapsBuilt(dir, NEW)).toMatchObject({ state: 'unknown', code: null });
    });

    it('SETTINGS-45: reads maps no installed asset code can rebuild as such, never current', () => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, NEW, at(GOOD));
        expect(readMapsBuilt(dir, null)).toMatchObject({
            code: {
                state: 'unbuildable',
                builtWith: { pluginId: 'plugin-a', name: 'Plugin A', version: '0.7.0' },
            },
        });
        fs.rmSync(path.join(dir, '.last-build.json'));
        fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
        expect(readMapsBuilt(dir, null)).toMatchObject({
            code: { state: 'unbuildable', builtWith: null },
        });
    });

    it('SETTINGS-45: identifies the code by its hash and its WebAssembly modules, in any order', () => {
        const a = { file: 'a.wasm', sha256: 'a'.repeat(64) };
        const b = { file: 'b.wasm', sha256: 'b'.repeat(64) };
        const code = 'c'.repeat(64);
        expect(assetCodeHash(code, [a, b])).toBe(assetCodeHash(code, [b, a]));
        expect(assetCodeHash(code, [a, b])).not.toBe(assetCodeHash(code, [a]));
        expect(assetCodeHash(code, [a])).not.toBe(
            assetCodeHash(code, [{ ...a, sha256: 'd'.repeat(64) }]),
        );
        expect(assetCodeHash(code, [a])).not.toBe(assetCodeHash('d'.repeat(64), [a]));
    });

    it.each([
        ['failed', { outcome: 'failed', replacedAll: true }],
        ['cancelled', { outcome: 'cancelled', replacedAll: true }],
        ['added over earlier maps (a partial source)', { outcome: 'done', replacedAll: false }],
    ] as const)('SETTINGS-46: keeps the earlier code after a run that %s', (_, run) => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, OLD, at(GOOD));
        recordRun(dir, { ...run, built: 2 }, NEW, at(LATER));
        expect(readMapsBuilt(dir, NEW)).toMatchObject({
            code: { state: 'older', builtWith: { version: '0.5.11' } },
        });
    });

    it('SETTINGS-46: a partial run over a record from before this was kept leaves it older', () => {
        fs.mkdirSync(dir);
        fs.writeFileSync(
            path.join(dir, '.last-build.json'),
            JSON.stringify({ schemaVersion: 1, builtAt: GOOD }),
        );
        recordRun(dir, { outcome: 'done', replacedAll: false, built: 2 }, NEW, at(LATER));
        expect(readMapsBuilt(dir, NEW)).toMatchObject({
            code: { state: 'older', builtWith: null },
        });
    });

    describe('SETTINGS-537: a retry of the same code records it', () => {
        const retry = {
            outcome: 'done',
            replacedAll: false,
            built: 1,
            keptFromThisCode: true,
        } as const;
        const failedRunThenStarted = (by: AssetCode) => {
            recordRun(dir, { outcome: 'failed', replacedAll: false, built: 2 }, by, at(GOOD));
            recordStarted(dir, by, at(LATER), process.pid);
        };

        it('after a failed run of this code, and keeps the time and code of a run that kept nothing', () => {
            failedRunThenStarted(NEW);
            recordRun(dir, { ...retry, keptFromThisCode: false }, NEW, at(LATER));
            expect(readMapsBuilt(dir, NEW)).toMatchObject({ code: { state: 'older' } });
            failedRunThenStarted(NEW);
            recordRun(dir, { ...retry, outcome: 'done' }, NEW, at(LATER));
            expect(readMapsBuilt(dir, NEW)).toMatchObject({ state: 'built', code: CURRENT });
        });

        it('not after a failed run of another code', () => {
            failedRunThenStarted(OLD);
            recordStarted(dir, NEW, at(LATER), process.pid);
            recordRun(dir, retry, NEW, at(LATER));
            expect(readMapsBuilt(dir, NEW)).toMatchObject({ code: { state: 'older' } });
        });

        it('not over maps an earlier record says another code built', () => {
            recordRun(dir, { ...WHOLE, built: 3 }, OLD, at(GOOD));
            recordRun(dir, { outcome: 'failed', replacedAll: false, built: 1 }, NEW, at(GOOD));
            recordStarted(dir, NEW, at(LATER), process.pid);
            recordRun(dir, retry, NEW, at(LATER));
            expect(readMapsBuilt(dir, NEW)).toMatchObject({
                code: { state: 'older', builtWith: { version: OLD.version } },
            });
        });
    });

    /* review fix: a record that can't be read threw in every later run, so the rebuild the
     * notice asks for failed and the notice stayed */
    it.each(['not json', '{"schemaVersion": 1, "builtAt": 3}'])(
        "SETTINGS-45: a rebuild replaces a record that can't be read (%s)",
        text => {
            fs.mkdirSync(dir);
            fs.writeFileSync(path.join(dir, '.last-build.json'), text);
            recordRun(dir, { outcome: 'done', replacedAll: false, built: 2 }, NEW, at(GOOD));
            expect(readMapsBuilt(dir, NEW)).toEqual({
                state: 'built',
                at: GOOD,
                code: { state: 'older', builtWith: null },
            });
            recordRun(dir, { ...WHOLE, built: 2 }, NEW, at(LATER));
            expect(readMapsBuilt(dir, NEW)).toEqual({ state: 'built', at: LATER, code: CURRENT });
        },
    );

    it('SETTINGS-46: a whole run with the installed code makes the maps current again', () => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, OLD, at(GOOD));
        recordRun(dir, { ...WHOLE, built: 3 }, NEW, at(LATER));
        expect(readMapsBuilt(dir, NEW)).toEqual({ state: 'built', at: LATER, code: CURRENT });
    });
});

/* MAP-106: whether the process that began a run is still there. A wrong "not running" lets two
 * builds write one folder, so only ESRCH reads as gone. */
describe('aliveElsewhere', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });
    const killFails = (code: string) =>
        vi.spyOn(process, 'kill').mockImplementation(() => {
            throw Object.assign(new Error(code), { code });
        });

    it('MAP-106: a process that answers signal 0 is alive', () => {
        const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
        expect(aliveElsewhere(4242)).toBe(true);
        expect(kill).toHaveBeenCalledWith(4242, 0);
    });

    it('MAP-106: this very process is not "elsewhere"', () => {
        const kill = vi.spyOn(process, 'kill');
        expect(aliveElsewhere(process.pid)).toBe(false);
        expect(kill).not.toHaveBeenCalled();
    });

    it('MAP-106: ESRCH (no such process) is gone', () => {
        killFails('ESRCH');
        expect(aliveElsewhere(4242)).toBe(false);
    });

    it('MAP-106: EPERM (there, but another user’s) is alive', () => {
        killFails('EPERM');
        expect(aliveElsewhere(4242)).toBe(true);
    });

    it('MAP-106: any other code is refused, not read as "not running"', () => {
        killFails('EINVAL');
        expect(() => aliveElsewhere(4242)).toThrow(/could not tell whether process 4242/);
    });
});

/* MAP-106: a pid written before this boot says nothing of the process now holding that number. */
describe('lastRunOf and a restart of the PC', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });
    const NOW_MS = Date.UTC(2026, 11, 24, 12, 0, 0);
    const UPTIME_S = 3600;
    const BOOT_MS = NOW_MS - UPTIME_S * 1000;
    const clock = { nowMs: NOW_MS, uptimeSeconds: UPTIME_S };
    const begunAt = (ms: number) => {
        recordStarted(dir, NEW, new Date(ms), 4242);
        return dir;
    };

    it('MAP-106: a begun record from before this boot is cut short, though its pid answers', () => {
        const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
        const out = begunAt(BOOT_MS - 60_000);
        expect(lastRunOf(out, clock)).toMatchObject({ unfinished: true, runningElsewhere: false });
        expect(kill).not.toHaveBeenCalled();
    });

    it('MAP-106: a begun record from after this boot with a live pid is still running', () => {
        vi.spyOn(process, 'kill').mockReturnValue(true);
        const out = begunAt(BOOT_MS + 60_000);
        expect(lastRunOf(out, clock)).toMatchObject({ unfinished: true, runningElsewhere: true });
    });

    it('MAP-106: a record just before the computed boot is kept, as the margin allows for a suspend', () => {
        vi.spyOn(process, 'kill').mockReturnValue(true);
        const out = begunAt(BOOT_MS - 5_000);
        expect(lastRunOf(out, clock)?.runningElsewhere).toBe(true);
    });

    it.each([
        ['missing', undefined],
        ['not a datetime', 'yesterday'],
    ])('MAP-106: a begun record whose time is %s is replaced, not read', (_name, startedAt) => {
        const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
        const out = begunAt(BOOT_MS + 60_000);
        const file = path.join(out, '.last-build.json');
        const record = JSON.parse(fs.readFileSync(file, 'utf8'));
        expect(record.started.at).toBeTypeOf('string');
        record.started.at = startedAt;
        fs.writeFileSync(file, JSON.stringify(record));
        expect(lastRunOf(out, clock)).toBeNull();
        expect(kill).not.toHaveBeenCalled();
    });

    it('MAP-106: an unexpected process-check code after this boot still throws', () => {
        vi.spyOn(process, 'kill').mockImplementation(() => {
            throw Object.assign(new Error('EINVAL'), { code: 'EINVAL' });
        });
        const out = begunAt(BOOT_MS + 60_000);
        expect(() => lastRunOf(out, clock)).toThrow(/could not tell whether process 4242/);
    });
});

/* #708: a release that changed one game's text changed the bundled code's hash for them all */
describe('mapsSince (SETTINGS-151 to SETTINGS-153)', () => {
    /* the plugin's installed code at `version`, its hash `h`, this game's maps last changed at `since` */
    const installedAt = (version: string, h: string, since?: string): AssetCode => ({
        ...code(version, h),
        ...(since ? { mapsSince: since } : {}),
    });
    const builtBy = (built: AssetCode) => {
        fs.mkdirSync(dir);
        recordRun(dir, { ...WHOLE, built: 3 }, built, at(GOOD));
    };

    it('SETTINGS-152: a release that changed only text is current for maps built by an earlier one', () => {
        builtBy(code('0.4.55', 'a'));
        expect(readMapsBuilt(dir, installedAt('0.4.56', 'b', '0.4.55'))).toMatchObject({
            code: CURRENT,
        });
    });

    it('SETTINGS-152: a release that changed the maps is older for maps built before it', () => {
        builtBy(code('0.4.55', 'a'));
        expect(readMapsBuilt(dir, installedAt('0.4.56', 'b', '0.4.56'))).toMatchObject({
            code: {
                state: 'older',
                builtWith: { pluginId: 'plugin-a', name: 'Plugin A', version: '0.4.55' },
            },
        });
    });

    it("SETTINGS-152: another game's change in the same plugin leaves this game's maps current", () => {
        /* one build of the plugin at 0.4.55 for two games; 0.4.56 changed only game one's maps */
        const dirOne = path.join(path.dirname(dir), 'one');
        const dirTwo = path.join(path.dirname(dir), 'two');
        for (const d of [dirOne, dirTwo]) {
            fs.mkdirSync(d);
            recordRun(d, { ...WHOLE, built: 3 }, code('0.4.55', 'a'), at(GOOD));
        }
        expect(readMapsBuilt(dirOne, installedAt('0.4.56', 'b', '0.4.56'))).toMatchObject({
            code: { state: 'older' },
        });
        expect(readMapsBuilt(dirTwo, installedAt('0.4.56', 'b', '0.4.55'))).toMatchObject({
            code: CURRENT,
        });
    });

    it('SETTINGS-153: maps built before mapsSince existed are judged by the version they record', () => {
        builtBy(code('0.4.50', 'a'));
        expect(readMapsBuilt(dir, installedAt('0.4.56', 'b', '0.4.55'))).toMatchObject({
            code: { state: 'older' },
        });
        expect(readMapsBuilt(dir, installedAt('0.4.56', 'b', '0.4.50'))).toMatchObject({
            code: CURRENT,
        });
    });

    it('SETTINGS-153: with no mapsSince the hash decides, as before', () => {
        builtBy(code('0.4.55', 'a'));
        expect(readMapsBuilt(dir, installedAt('0.4.56', 'b'))).toMatchObject({
            code: { state: 'older' },
        });
    });

    it('SETTINGS-153: maps built by another plugin, or by a version past the installed one, are older', () => {
        builtBy({ ...code('0.4.56', 'a'), pluginId: 'plugin-b' });
        expect(readMapsBuilt(dir, installedAt('0.4.56', 'b', '0.4.55'))).toMatchObject({
            code: { state: 'older' },
        });
        const later = path.join(path.dirname(dir), 'later');
        fs.mkdirSync(later);
        recordRun(later, { ...WHOLE, built: 3 }, code('0.4.60', 'a'), at(GOOD));
        expect(readMapsBuilt(later, installedAt('0.4.56', 'b', '0.4.55'))).toMatchObject({
            code: { state: 'older' },
        });
    });

    it('SETTINGS-153: a record that names no builder stays older whatever mapsSince says', () => {
        fs.mkdirSync(dir);
        fs.writeFileSync(
            path.join(dir, '.last-build.json'),
            JSON.stringify({ schemaVersion: 1, builtAt: GOOD }),
        );
        expect(readMapsBuilt(dir, installedAt('0.4.56', 'b', '0.4.1'))).toMatchObject({
            code: { state: 'older', builtWith: null },
        });
    });
});
