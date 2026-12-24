import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    RUNS_IN,
    TABLE_END,
    TABLE_START,
    gamesTable,
    spliceGamesTable,
    supportedGames,
    writeGamesTable,
} from '../tools/readme-games.mjs';

/* The README for players (docs/specs/readme-players.md): its generated table, its picture, its credits. */
const ROOT = path.resolve(import.meta.dirname, '..');
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const lock: { plugins: Array<{ id: string }> } = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8'),
);
interface Manifest {
    games: Array<{ title: string }>;
    credits?: Array<{ url?: string }>;
}
const manifest = (id: string): Manifest => {
    const parsed: Manifest = JSON.parse(
        fs.readFileSync(path.join(ROOT, 'tests/fixtures/plugin-manifests', `${id}.json`), 'utf8'),
    );
    return parsed;
};

const section = (heading: string): string => {
    const from = readme.indexOf(`\n## ${heading}`);
    expect(from).toBeGreaterThan(-1);
    const next = readme.indexOf('\n## ', from + 1);
    return readme.slice(from, next < 0 ? undefined : next);
};

describe('the README', () => {
    it('README-01: has its sections in the ticket order', () => {
        const at = [
            '# GameSlate',
            '![',
            '## Supported games and systems',
            '## Install',
            '## Is it safe?',
            '## Something wrong? Report a problem',
            '## How AI is used here',
            '## Credits',
            '## Disclaimer',
        ].map(h => readme.indexOf(h));
        expect(at.every(i => i >= 0)).toBe(true);
        expect([...at].sort((a, b) => a - b)).toEqual(at);
    });

    it('README-02: the games table is what the tool renders (the generated table is not stale)', () => {
        expect(readme).toBe(spliceGamesTable(readme, ROOT));
    });

    it('README-02: a stale table is caught, and the tool refuses a README without markers', () => {
        const stale = readme.replace('| Doom | Doom |', '| Doom | Quake |');
        expect(stale).not.toBe(readme);
        expect(spliceGamesTable(stale, ROOT)).toBe(readme);
        expect(() => spliceGamesTable('no markers', ROOT)).toThrow(TABLE_START);
        expect(readme.indexOf(TABLE_START)).toBeLessThan(readme.indexOf(TABLE_END));
    });

    it("README-02: pinning a version puts it in the table, and leaves the README's own text", () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'readme-games-'));
        try {
            const copies = path.join(root, 'tests/fixtures/plugin-manifests');
            fs.mkdirSync(copies, { recursive: true });
            fs.writeFileSync(
                path.join(copies, 'n64.json'),
                JSON.stringify({ name: 'N64', games: [{ title: 'A Game' }] }),
            );
            const pin = { id: 'n64', repo: 'Owner/gameslate-n64', version: '9.8.7' };
            fs.writeFileSync(
                path.join(root, 'plugins.lock.json'),
                JSON.stringify({ plugins: [pin] }),
            );
            const file = path.join(root, 'README.md');
            fs.writeFileSync(file, `before\n${TABLE_START}\n0.0.1\n${TABLE_END}\nafter\n`);
            writeGamesTable(root);
            const written = fs.readFileSync(file, 'utf8');
            expect(written).toContain(
                '| A Game | N64 | RetroArch | [gameslate-n64](https://github.com/Owner/gameslate-n64) 9.8.7 |',
            );
            expect(written).not.toContain('0.0.1');
            expect(written.startsWith('before\n') && written.endsWith('\nafter\n')).toBe(true);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it('README-02: has a row for every game of every pinned plugin, PlayStation and GameCube too', () => {
        const table = gamesTable(ROOT);
        for (const { id } of lock.plugins) {
            expect(RUNS_IN[id], `RUNS_IN lacks ${id}`).toBeTruthy();
            for (const game of manifest(id).games) expect(table).toContain(`| ${game.title} |`);
        }
        const systems = new Set(supportedGames(ROOT).map(g => g.system));
        expect(systems).toContain('PlayStation');
        expect(systems).toContain('GameCube');
    });

    it('README-03: the picture is an approved Freedoom screen', () => {
        const picture = /!\[[^\]]*\]\((tests\/ui-baselines\/[^)]+)\)/.exec(readme)?.[1];
        expect(picture).toBe('tests/ui-baselines/doom-map.png');
        expect(fs.existsSync(path.join(ROOT, picture ?? ''))).toBe(true);
        expect(readme).toContain('Freedoom');
    });

    it('README-04: names Windows and Linux, and claims no one-step Linux install', () => {
        const install = section('Install');
        expect(install).toContain('GameSlate-<version>-Setup.exe');
        expect(install).toContain('**Linux.**');
        expect(install).toMatch(/one-step installer is being\s+built \(#23\) and is not finished/);
        expect(install).not.toMatch(/curl[^\n]*\| *sh/);
    });

    it('README-05: every credited link is credited by a pinned plugin', () => {
        const credited = new Set(
            lock.plugins.flatMap(p => (manifest(p.id).credits ?? []).map(c => c.url ?? '')),
        );
        const links = [...section('Credits').matchAll(/\]\((https?:[^)]+)\)/g)].map(
            m => m[1] ?? '',
        );
        const own = new Set(['https://tasvideos.org/', 'https://retroachievements.org/']);
        expect(links.length).toBeGreaterThan(20);
        expect(
            links.filter(
                u =>
                    !credited.has(u) &&
                    !credited.has(`${u}/`) &&
                    !own.has(u) &&
                    !u.endsWith('THIRD_PARTY_NOTICES.md'),
            ),
        ).toEqual([]);
    });

    it('README-06: holds the AI statement and the disclaimer, and a link, not an address, for rights holders', () => {
        const ai = section('How AI is used here');
        expect(ai).toMatch(/responsible for what ships/);
        expect(ai).toMatch(/Co-Authored-By: Claude/);
        const disclaimer = section('Disclaimer');
        expect(disclaimer).toContain('not made, endorsed or sponsored by, or');
        expect(disclaimer).toContain('contains no games, ROMs, or artwork or audio');
        expect(disclaimer).toContain('https://github.com/Ryandev/gameslate/issues/new');
        expect(readme).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
    });

    it('README-07: links a bug report form that asks the four things', () => {
        const form = fs.readFileSync(
            path.join(ROOT, '.github/ISSUE_TEMPLATE/bug_report.yml'),
            'utf8',
        );
        for (const id of ['what-happened', 'game', 'os', 'gameslate-version']) {
            expect(form).toContain(`id: ${id}`);
        }
        expect(readme).toContain('issues/new?template=bug_report.yml');
    });

    it('README-08: links where the developer detail moved', () => {
        for (const doc of ['development.md', 'install-linux-manual.md', 'safety.md']) {
            expect(fs.existsSync(path.join(ROOT, 'docs', doc))).toBe(true);
            expect(readme).toContain(`docs/${doc}`);
        }
    });

    it('README-08: every relative link in the README and docs/safety.md names a file that exists', () => {
        for (const [file, text] of [
            ['README.md', readme],
            ['docs/safety.md', fs.readFileSync(path.join(ROOT, 'docs/safety.md'), 'utf8')],
        ]) {
            const base = path.dirname(path.join(ROOT, file));
            const targets = [...text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)]
                .map(m => m[1])
                .filter(t => !/^[a-z]+:/i.test(t));
            for (const target of targets) {
                expect(fs.existsSync(path.join(base, target)), `${file}: ${target}`).toBe(true);
            }
        }
    });
});
