import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* The README for players (docs/specs/readme-players.md): its games paragraph, its picture, its credits. */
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
            '# Mabel',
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

    it('README-02: has no games table and no plugin version, and links every pinned plugin repository by name', () => {
        expect(readme).not.toContain('mabel:games-table');
        expect(readme).not.toMatch(/^\| Game \|/m);
        const lockFull: { plugins: Array<{ id: string; repo: string; version: string }> } =
            JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8'));
        const games = section('Supported games and systems');
        for (const { id, repo, version } of lockFull.plugins) {
            expect(games, `${repo} is linked`).toContain(
                `[${repo.split('/')[1]}](https://github.com/${repo})`,
            );
            expect(readme, `${id} ${version} is a churning number`).not.toContain(version);
        }
        expect(readme).not.toMatch(/mabelguide-[a-z0-9]+\]\([^)]*\)\s+v?\d+\.\d+\.\d+/);
    });

    it('README-02: every pinned plugin lists the games it supports in its manifest copy, so the plugin repository is where a player finds them', () => {
        for (const { id } of lock.plugins) expect(manifest(id).games.length).toBeGreaterThan(0);
    });

    it('README-02: a pin touches no README: the pin tools neither write, stage nor check it', () => {
        for (const file of ['tools/pin-plugin.mjs', 'tools/release-plugins.mjs']) {
            expect(fs.readFileSync(path.join(ROOT, file), 'utf8'), file).not.toMatch(
                /'README\.md'|readme-games|writeGamesTable/,
            );
        }
        expect(fs.existsSync(path.join(ROOT, 'tools/readme-games.mjs'))).toBe(false);
    });

    it('README-03: the picture is an approved Freedoom screen', () => {
        const picture = /!\[[^\]]*\]\((tests\/ui-baselines\/[^)]+)\)/.exec(readme)?.[1];
        expect(picture).toBe('tests/ui-baselines/doom-map.png');
        expect(fs.existsSync(path.join(ROOT, picture ?? ''))).toBe(true);
        expect(readme).toContain('Freedoom');
    });

    it('README-04: names Windows and Linux, and gives the one-line Linux install with no word that it is unfinished', () => {
        const install = section('Install');
        expect(install).toContain('Mabel-<version>-Setup.exe');
        expect(install).toContain('**Linux.**');
        expect(install).toContain('one-line install');
        expect(install).toContain('docs/install-linux-manual.md');
        expect(install).not.toMatch(/is not\s+finished|being\s+built/);
        /* the line itself, naming a release's tag (the lead, #1120: a pointer to a site that denies it is no install) */
        expect(install).toMatch(
            /curl -fsSL [^\n]*\/v\d+\.\d+\.\d+\/deploy\/linux\/install\.sh \| sh/,
        );
        const manual = fs.readFileSync(path.join(ROOT, 'docs/install-linux-manual.md'), 'utf8');
        expect(manual).not.toMatch(/is not\s+finished/);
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
        expect(disclaimer).toContain('https://github.com/mabelguide/mabelguide/issues/new');
        expect(readme).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
    });

    it('README-07: links a bug report form that asks the four things', () => {
        const form = fs.readFileSync(
            path.join(ROOT, '.github/ISSUE_TEMPLATE/bug_report.yml'),
            'utf8',
        );
        for (const id of ['what-happened', 'game', 'os', 'mabel-version']) {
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
