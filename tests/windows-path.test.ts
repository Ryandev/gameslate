import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isOlder, lostBetween, missingFrom, stuckBecause } from '../tools/windows-path-judge.mjs';
import { refuseOutsideActions } from '../tools/windows-path-mabel.mjs';

/*
 * What the Windows path workflow compares and when it runs (docs/specs/windows.md, WINDOWS-29). The
 * path itself needs a Windows machine nobody uses: .github/workflows/windows-path-published.yml, and
 * windows-path.yml for the next release.
 */

const REPO = path.resolve(import.meta.dirname, '..');
const workflowOf = (name: string) =>
    fs.readFileSync(path.join(REPO, '.github/workflows', name), 'utf8');

/** Every file of ours a tool loads or starts as a program of its own, itself included. */
function filesOf(file: string, seen = new Set<string>()): Set<string> {
    if (seen.has(file)) return seen;
    seen.add(file);
    const source = fs.readFileSync(path.join(REPO, file), 'utf8');
    const loaded = [...source.matchAll(/(?:from|import) '(\.[^']+)'/g)].map(([, name = '']) =>
        path.posix.join(path.posix.dirname(file), name),
    );
    const started = [...source.matchAll(/path\.join\(TOOLS, '([\w-]+\.(?:mjs|ts))'\)/g)].map(
        ([, name = '']) => `tools/${name}`,
    );
    for (const other of [...loaded, ...started])
        if (/\.mjs$|^tools\//.test(other)) filesOf(other, seen);
    return seen;
}

/** The path scripts a workflow runs. */
const runBy = (name: string) =>
    [...workflowOf(name).matchAll(/run: node tools\/(windows-path-[\w-]+\.mjs)/g)].map(
        ([, script = '']) => script,
    );

/** The windows-path scripts one runs, itself included. */
function scriptsOf(name: string, seen = new Set<string>()): Set<string> {
    if (seen.has(name)) return seen;
    seen.add(name);
    const source = fs.readFileSync(path.join(REPO, 'tools', name), 'utf8');
    for (const [, other = ''] of source.matchAll(/from '\.\/(windows-path-[\w-]+\.mjs)'/g))
        scriptsOf(other, seen);
    return seen;
}

const kept = {
    plugins: [
        { id: 'one', version: '1.9.0', live: true },
        { id: 'two', version: '0.4.0', live: false },
    ],
    main: 'pc',
    devices: [{ id: 'a', name: 'iPhone' }],
    phone: 'paired',
    lan: true,
    updatesOn: true,
    mapsState: 'built',
    mapFiles: { 'maps/E1M1.json': 'aa', 'maps/E1M2.json': 'bb' },
    donePins: { game: ['pin'] },
};

describe('WINDOWS-29: what an update may not lose', () => {
    it('passes what is kept, a plugin that moved on, and a new map file', () => {
        expect(missingFrom(kept)).toEqual([]);
        const after = {
            ...kept,
            plugins: [
                { id: 'one', version: '1.10.0', live: true },
                { id: 'two', version: '0.4.0', live: false },
                { id: 'new', version: '0.1.0', live: true },
            ],
            mapFiles: { ...kept.mapFiles, 'maps/E1M3.json': 'cc' },
        };
        expect(lostBetween(kept, after)).toEqual([]);
    });

    it.each([
        ['a plugin gone', { plugins: kept.plugins.slice(1) }, 'the plugin one is gone'],
        [
            'an older plugin',
            { plugins: [{ id: 'one', version: '1.8.9', live: true }, kept.plugins[1]] },
            'one went back from 1.9.0 to 1.8.9',
        ],
        [
            'a switch back on',
            { plugins: [kept.plugins[0], { id: 'two', version: '0.4.0', live: true }] },
            "two's live switch was false, is true",
        ],
        ['a map gone', { mapFiles: { 'maps/E1M1.json': 'aa' } }, 'maps/E1M2.json is gone'],
        ['a map changed', { mapFiles: { ...kept.mapFiles, 'maps/E1M2.json': 'x' } }, 'changed'],
        ['the primary device', { main: 'none' }, 'main was "pc", is "none"'],
        ['the paired devices', { devices: [] }, 'devices was'],
        ['the phone let in', { phone: 'unpaired' }, 'phone was "paired", is "unpaired"'],
        ['the network switch', { lan: false }, 'lan was true, is false'],
        ['the updates switch', { updatesOn: false }, 'updatesOn was true, is false'],
        ['the maps', { mapsState: 'none' }, 'mapsState was "built", is "none"'],
        ['the marked pins', { donePins: {} }, 'donePins was'],
    ])('says so for %s', (_what, change, said) => {
        const lost = lostBetween(kept, { ...kept, ...change });
        expect(lost).toHaveLength(1);
        expect(lost[0]).toContain(said);
    });

    it.each([
        ['no plugin', { plugins: [] }, 2],
        ['no switch moved', { plugins: kept.plugins.slice(0, 1) }, 1],
        ['no primary device', { main: 'none' }, 1],
        ['no device', { devices: [] }, 1],
        ['a phone not paired', { phone: 'unpaired' }, 1],
        ['no network', { lan: false }, 1],
        ['no maps', { mapsState: 'none', mapFiles: {} }, 2],
        ['no pin', { donePins: {} }, 1],
    ])('has nothing to compare with %s before the update', (_what, change, problems) => {
        expect(missingFrom({ ...kept, ...change })).toHaveLength(problems);
    });

    it('orders versions by number', () => {
        expect(isOlder('0.9.9', '0.10.0')).toBe(true);
        expect(isOlder('0.10.0', '0.9.9')).toBe(false);
        expect(isOlder('1.0.0', '1.0.0')).toBe(false);
    });

    it('stops at an update that waits for somebody, and not at one on its way', () => {
        expect(stuckBecause({ kind: 'needs-yes' })).toContain('needs-yes');
        expect(stuckBecause({ kind: 'put-back' })).toContain('put-back');
        for (const kind of ['not-checked', 'checking', 'up-to-date', 'ready', 'failed'])
            expect(stuckBecause({ kind })).toBeNull();
    });
});

describe('WINDOWS-29: where and when it runs', () => {
    it("installs only on GitHub's own Windows machines", () => {
        const github = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' };
        expect(() => refuseOutsideActions('win32', github)).not.toThrow();
        expect(() => refuseOutsideActions('linux', github)).toThrow(/Windows only/);
        expect(() => refuseOutsideActions('win32', {})).toThrow(/GitHub's own machines/);
        expect(() =>
            refuseOutsideActions('win32', { ...github, RUNNER_ENVIRONMENT: 'self-hosted' }),
        ).toThrow(/GitHub's own machines/);
    });

    it.each(['windows-path-published.yml', 'windows-path.yml'])(
        'runs %s by hand and for its own paths, on both images, each to its end, with no secret',
        name => {
            const workflow = workflowOf(name);
            const triggers = workflow.slice(
                workflow.indexOf('\non:'),
                workflow.indexOf('\npermissions:'),
            );
            expect(triggers).toContain('workflow_dispatch:');
            expect(triggers).toContain('paths:');
            expect(triggers).not.toMatch(/push:|schedule:|pull_request_target/);
            expect(workflow).toContain('os: [windows-latest, windows-2022]');
            expect(workflow).toContain('fail-fast: false');
            expect(workflow).not.toMatch(/secrets\.|continue-on-error|: write/);
        },
    );

    it.each([
        ['windows-path-published.mjs', 'windows-path-published.yml'],
        ['windows-path-next.mjs', 'windows-path.yml'],
        ['windows-path-choices.mjs', 'windows-path.yml'],
        ['windows-path-held.mjs', 'windows-path.yml'],
        ['windows-path-pages.mjs', 'windows-path.yml'],
    ])('%s, run by %s, refuses any other machine before all else', (script, workflow) => {
        expect(runBy(workflow)).toContain(script);
        const source = fs.readFileSync(path.join(REPO, 'tools', script), 'utf8');
        expect(source).toMatch(
            /\nasync function main\([^)]*\) \{\n {4}(?:const places = )?(?:steps\.)?onlyOnAnEmptyMachine\(\);\n/,
        );
    });

    it('has no other path script: a new one joins the table above', () => {
        const all = [...runBy('windows-path-published.yml'), ...runBy('windows-path.yml')];
        expect(all.sort()).toEqual([
            'windows-path-choices.mjs',
            'windows-path-held.mjs',
            'windows-path-next.mjs',
            'windows-path-pages.mjs',
            'windows-path-published.mjs',
        ]);
    });

    it('runs the next release for a change to any tool file it loads or starts', () => {
        const places = [...workflowOf('windows-path.yml').matchAll(/^ {6}- '(.*)'$/gm)].map(
            ([, place = '']) => place,
        );
        const starts = (file: string) =>
            places.some(place => !place.startsWith('!') && path.posix.matchesGlob(file, place));
        const files = runBy('windows-path.yml').flatMap(script => [...filesOf(`tools/${script}`)]);
        for (const met of ['tools/windows-tray-check.mjs', 'tools/ui-check-no-game-body.mjs'])
            expect(files).toContain(met);
        expect(files.filter(file => !starts(file))).toEqual([]);
    });

    it('names a start with nothing newer to become by what was not seen', () => {
        const workflow = workflowOf('windows-path-published.yml');
        expect(workflow).toMatch(
            /name: \$\{\{ matrix\.from == needs\.newest\.outputs\.version && format\('NOT SEEN, /,
        );
        expect(workflow).toContain('needs: newest');
    });

    it('runs the published path for a change to its own scripts, each of them', () => {
        const workflow = workflowOf('windows-path-published.yml');
        expect(workflow).toContain('node tools/windows-path-published.mjs');
        const listed = [...workflow.matchAll(/- 'tools\/([\w-]+\.mjs)'/g)].map(([, name]) => name);
        expect(listed.sort()).toEqual([...scriptsOf('windows-path-published.mjs')].sort());
    });
});
