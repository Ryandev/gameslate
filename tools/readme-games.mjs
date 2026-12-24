#!/usr/bin/env node
/*
 * Renders the README's "Supported games" table between its markers, from the manifests of the
 * plugin releases pinned in plugins.lock.json (tests/fixtures/plugin-manifests/, the copies
 * `tools/pin-plugin.mjs` keeps in step with the lock). The website's table (#312) reads the same
 * `supportedGames` rows. A test fails when the README's table is not what this makes
 * (docs/specs/readme-players.md, README-02). Run `node tools/readme-games.mjs` to update it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TABLE_START = '<!-- gameslate:games-table:start -->';
export const TABLE_END = '<!-- gameslate:games-table:end -->';

/*
 * What each plugin reads its games in. The manifests do not say, so this is kept by hand, from the
 * plugins' own credits and READMEs; a test fails on a pinned plugin with no entry here.
 */
export const RUNS_IN = {
    dreamcast: 'RetroArch (Flycast core)',
    gamecube: 'RetroArch (Dolphin core)',
    idtech1: 'dsda-doom',
    n64: 'RetroArch',
    'perfect-dark': 'the Perfect Dark PC port',
    ps1: 'RetroArch or DuckStation',
    ps3: 'RPCS3',
    shipofharkinian: 'Ship of Harkinian and 2 Ship 2 Harkinian',
    'timesplitters-2': 'TS2 Redux, under Proton',
    xbox360: 'Xenia Canary, under Proton',
};

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/** One row per game of every pinned plugin, in the lock's order and then the manifest's. */
export function supportedGames(repoRoot) {
    const lock = readJson(path.join(repoRoot, 'plugins.lock.json'));
    return lock.plugins.flatMap(pin => {
        const manifest = readJson(
            path.join(repoRoot, 'tests/fixtures/plugin-manifests', `${pin.id}.json`),
        );
        return manifest.games.map(game => ({
            title: game.title,
            system: manifest.name,
            pluginId: pin.id,
            repo: pin.repo,
            version: pin.version,
            runsIn: RUNS_IN[pin.id],
        }));
    });
}

const cell = s => String(s).replace(/\|/g, '\\|');

/** The Markdown table, games sorted by system then title. */
export function gamesTable(repoRoot) {
    const rows = supportedGames(repoRoot).sort(
        (a, b) => a.system.localeCompare(b.system) || a.title.localeCompare(b.title),
    );
    return [
        '| Game | System | Read in | Plugin |',
        '|---|---|---|---|',
        ...rows.map(
            r =>
                `| ${cell(r.title)} | ${cell(r.system)} | ${cell(r.runsIn)} | [${r.repo.split('/')[1]}](https://github.com/${r.repo}) ${r.version} |`,
        ),
    ].join('\n');
}

/** The README with the region between the markers replaced by the table. */
export function spliceGamesTable(readme, repoRoot) {
    const start = readme.indexOf(TABLE_START);
    const end = readme.indexOf(TABLE_END);
    if (start < 0 || end < start) throw new Error(`README needs ${TABLE_START} ... ${TABLE_END}`);
    return `${readme.slice(0, start + TABLE_START.length)}\n\n${gamesTable(repoRoot)}\n\n${readme.slice(end)}`;
}

/** Brings README.md's table in step with the pins on disk; `tools/pin-plugin.mjs` runs it too. */
export function writeGamesTable(repoRoot) {
    const file = path.join(repoRoot, 'README.md');
    fs.writeFileSync(file, spliceGamesTable(fs.readFileSync(file, 'utf8'), repoRoot));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    writeGamesTable(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
    console.log('wrote README.md');
}
