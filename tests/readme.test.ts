import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* The README (docs/specs/readme-players.md): short, with the rest on the site and in docs/. */
const ROOT = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const readme = read('README.md');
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

const section = (heading: string, text = readme): string => {
    const from = text.indexOf(`\n## ${heading}`);
    expect(from).toBeGreaterThan(-1);
    const next = text.indexOf('\n## ', from + 1);
    return text.slice(from, next < 0 ? undefined : next);
};

describe('the README', () => {
    it('README-01: has its sections in order, and stays short', () => {
        const at = [
            '# Mabel',
            '![',
            '## Install',
            '## Security',
            '## Help, or join in',
            "## How it's made",
            '## Licence',
        ].map(h => readme.indexOf(h));
        expect(at.every(i => i >= 0)).toBe(true);
        expect([...at].sort((a, b) => a - b)).toEqual(at);
        /* what grows here goes on the site or in docs/, and is linked */
        expect(readme.split(/\s+/).length).toBeLessThan(550);
    });

    it('README-02: has no games table and no plugin version, and sends a player to the site for the games', () => {
        expect(readme).not.toMatch(/^\| Game \|/m);
        const pins: { plugins: Array<{ id: string; version: string }> } = JSON.parse(
            read('plugins.lock.json'),
        );
        for (const { id, version } of pins.plugins) {
            expect(readme, `${id} ${version} is a churning number`).not.toContain(version);
        }
        expect(readme).toContain(
            '[Supported games](https://mabelguide.github.io/mabelguide/#games)',
        );
        expect(readme).toContain('[its own repository](https://github.com/mabelguide)');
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

    it('README-03: its one picture is the site’s own, of Freedoom, and says so', () => {
        const pictures = [...readme.matchAll(/!\[[^\]]*\]\((?!https:)([^)]+)\)/g)].map(m => m[1]);
        expect(pictures).toEqual(['docs/pictures/devices.png']);
        expect(fs.existsSync(path.join(ROOT, 'docs/pictures/devices.png'))).toBe(true);
        expect(readme).toContain('_Pictures: Freedoom, a free game._');
    });

    it('README-04: names Windows and Linux, and gives the one-line Linux install with no word that it is unfinished', () => {
        const install = section('Install');
        expect(readme).toContain('start each game through Mabel: [set `mabel run`');
        expect(readme).toContain('Both must be on the same network');
        expect(readme).toMatch(/Two things can leave your PC.*Chat.*problem report/);
        expect(install).toContain('Mabel-<version>-Setup.exe');
        expect(install).toContain('**Linux:** one line installs it');
        expect(install).toContain('docs/install-windows.md');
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
        const links = [
            ...section('Credits', read('docs/credits.md')).matchAll(/\]\((https?:[^)]+)\)/g),
        ].map(m => m[1] ?? '');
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
        const ai = section('How AI is used here', read('docs/how-ai-is-used.md'));
        expect(ai).toMatch(/responsible for what ships/);
        expect(ai).toMatch(/Co-Authored-By: Claude/);
        const disclaimer = section('Disclaimer', read('docs/credits.md'));
        expect(disclaimer).toContain('not made, endorsed or sponsored by, or');
        expect(disclaimer).toContain('contains no games, ROMs, or artwork or audio');
        expect(disclaimer).toContain('https://github.com/mabelguide/mabelguide/issues/new');
        for (const text of [readme, ai, disclaimer]) {
            expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
        }
        expect(readme).toMatch(/Most of Mabel is written with AI/);
        expect(readme).toContain('docs/how-ai-is-used.md');
        expect(readme).toContain('docs/credits.md#disclaimer');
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
        for (const doc of [
            'development.md',
            'install-linux-manual.md',
            'install-windows.md',
            'safety.md',
            'how-ai-is-used.md',
            'credits.md',
        ]) {
            expect(fs.existsSync(path.join(ROOT, 'docs', doc))).toBe(true);
            expect(readme).toContain(`docs/${doc}`);
        }
    });

    it('README-08: every relative link in the README and the pages it sends to names a file that exists', () => {
        for (const file of [
            'README.md',
            'docs/safety.md',
            'docs/install-windows.md',
            'docs/how-ai-is-used.md',
            'docs/credits.md',
        ]) {
            const text = read(file);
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
