#!/usr/bin/env node
/*
 * A player's whole path with the published releases (docs/specs/windows.md, WINDOWS-29), on a
 * Windows machine GitHub throws away: the published 2.5.0 is installed, set up and used, updates
 * are switched on, and it must become the newest published release by itself with everything kept;
 * then it is uninstalled. Publishes nothing and makes no key.
 *   node tools/windows-path-published.mjs <report folder>
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { freedoom1Wad } from './freedoom-wad.mjs';
import { readZip } from './package-windows-tester.mjs';
import { lostBetween, missingFrom, stuckBecause } from './windows-path-judge.mjs';
import * as mabel from './windows-path-mabel.mjs';
import { becomesTheNewPage, openPage } from './windows-path-page.mjs';
import { pairPhone, phoneGetsPage, whoIsPhone } from './windows-path-phone.mjs';

const RELEASES = 'https://github.com/mabelguide/mabelguide/releases';
/* the oldest release that can update itself to today's: its product and keys are the same */
const FROM = {
    version: '2.5.0',
    sha256: '103c88b62bed749042516157d3d570adb47fd11532a953d658c8cad34359549d',
};
const MINUTE_MS = 60_000;
/* `folder` as the plugin names it, and as Mabel offers it */
const DOOM = { plugin: 'idtech1', game: 'doom', folder: '~/Games/Doom/wads' };

const started = performance.now();
const say = line =>
    console.log(
        `[${String(Math.round((performance.now() - started) / 1000)).padStart(5)} s] ${line}`,
    );

async function newestPublished() {
    const answer = await fetch(`${RELEASES}/latest`, { redirect: 'manual' });
    const version = /\/tag\/v(\d+\.\d+\.\d+)$/.exec(answer.headers.get('location') ?? '')?.[1];
    if (!version) throw new Error(`GitHub named no newest release (${answer.status})`);
    if (version === FROM.version) throw new Error(`${version} is the newest: nothing to update to`);
    return version;
}

async function downloadSetup(folder) {
    const name = `Mabel-${FROM.version}-Setup.exe`;
    const answer = await fetch(`${RELEASES}/download/v${FROM.version}/${name}`);
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    const bytes = Buffer.from(await answer.arrayBuffer());
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== FROM.sha256) throw new Error(`${name}'s sha256 is ${sha256}`);
    const file = path.join(folder, name);
    fs.writeFileSync(file, bytes);
    say(`downloaded the published ${name}, ${bytes.length} bytes, its sha256 as pinned`);
    return file;
}

const comesUp = () =>
    mabel.waitFor('Mabel to answer', () => mabel.askIfThere('/healthz'), 3 * MINUTE_MS);

async function pluginsArrive() {
    const list = await mabel.waitFor(
        "the installer's plugins to arrive",
        async () => {
            const now = await mabel.askIfThere('/api/plugins');
            if (now?.chosen === 'failed') throw new Error(`a plugin failed: ${now.installError}`);
            return now && now.chosen === null && now.plugins.length > 0 ? now : null;
        },
        10 * MINUTE_MS,
    );
    const { ids } = JSON.parse(
        fs.readFileSync(path.join(mabel.placesOfMabel().app, 'plugins-wanted.json'), 'utf8'),
    );
    const absent = ids.filter(id => !list.plugins.some(plugin => plugin.id === id));
    if (absent.length > 0 || list.refused.length > 0)
        throw new Error(`not loaded: ${absent} refused: ${JSON.stringify(list.refused)}`);
    say(
        `all ${ids.length} plugins the installer chose are installed and loaded: ${ids.join(', ')}`,
    );
}

async function pairThePhone(places) {
    const network = await mabel.askMabel('/api/network', { lan: true });
    const code = await mabel.askMabel('/api/pairing/add', {});
    const target = {
        address: new URL(network.addressLink).hostname,
        name: new URL(code.link).hostname,
        port: mabel.PORT,
        authority: fs.readFileSync(path.join(places.config, 'tls', 'authority.pem')),
    };
    const cookie = await pairPhone(target, code.link);
    say('other devices let in; a stand-in phone paired over the network address and https');
    return { target, cookie };
}

/* Windows has no `unzip` */
const unzipHere = (zipFile, entry) => readZip(fs.readFileSync(zipFile)).get(entry);

async function buildMaps(places) {
    const folder = path.join(places.home, ...DOOM.folder.split('/').slice(1));
    fs.mkdirSync(folder, { recursive: true });
    const wad = await freedoom1Wad(process.cwd(), {}, undefined, { unzip: unzipHere });
    fs.copyFileSync(wad, path.join(folder, 'freedoom1.wad'));
    const doomOf = list => list.plugins.find(plugin => plugin.id === DOOM.plugin);
    await mabel.waitFor(
        'Mabel to offer the Doom folder',
        async () => {
            const game = doomOf(await mabel.askMabel('/api/plugins')).games.find(
                other => other.id === DOOM.game,
            );
            return game.sources.some(other => other.folder === DOOM.folder && !other.blocked);
        },
        2 * MINUTE_MS,
    );
    const { files } = doomOf(await mabel.askMabel('/api/plugins'));
    await mabel.askMabel('/api/plugins/files', { pluginId: DOOM.plugin, grants: files.grants });
    await mabel.askMabel('/api/jobs/start', { gameId: DOOM.game, folder: DOOM.folder });
    const job = await mabel.waitFor(
        'the maps to be built',
        async () => {
            const { job: now } = await mabel.askMabel('/api/plugins');
            return now.state === 'running' ? null : now;
        },
        12 * MINUTE_MS,
    );
    if (job.state !== 'done' || job.failed > 0)
        throw new Error(`the build: ${JSON.stringify(job)}`);
    say(`built Freedoom's maps from the player's own folder: ${job.built} parts`);
}

async function setOneSwitch() {
    const { plugins } = await mabel.askMabel('/api/plugins');
    const other = plugins.find(plugin => plugin.id !== DOOM.plugin && plugin.features.live.on);
    await mabel.askMabel('/api/plugins/feature', {
        pluginId: other.id,
        feature: 'live',
        on: false,
    });
    await mabel.helloOf({
        type: 'pin:done',
        gameId: DOOM.game,
        pinKey: 'windows-path-check',
        done: true,
    });
    say(`switched off ${other.name}'s live reading, and marked one Doom pin done`);
}

/** All a player would miss, as Mabel itself says it now. */
async function lookAround(places, phone) {
    const list = await mabel.askMabel('/api/plugins');
    const pairing = await mabel.askMabel('/api/pairing');
    const updates = await mabel.askMabel('/api/updates');
    const hello = await mabel.helloOf();
    const { maps } = await mabel.askMabel(`/api/maps-built/${DOOM.game}`);
    return {
        installed: updates.installed,
        appsListVersion: mabel.versionInAppsList(),
        updatesOn: updates.on,
        status: updates.status,
        plugins: list.plugins.map(plugin => ({
            id: plugin.id,
            version: plugin.version,
            live: plugin.features.live.on,
        })),
        refused: list.refused,
        main: pairing.main,
        devices: pairing.devices.map(device => ({ id: device.id, name: device.name })),
        phone: await whoIsPhone(phone.target, phone.cookie),
        phoneGetsPage: await phoneGetsPage(phone.target, phone.cookie),
        lan: (await mabel.askMabel('/api/network')).lan,
        mapsState: maps.state,
        mapFiles: mabel.filesUnder(path.join(places.data, 'local-assets', DOOM.game)),
        donePins: hello.completedPins,
    };
}

const inShort = look => ({ ...look, mapFiles: `${Object.keys(look.mapFiles).length} files` });

function oneMabelRuns(places) {
    const running = mabel.processesOf(places.app);
    if (running.length !== 1) throw new Error(`not one Mabel but: ${running.join('; ')}`);
    say(`one Mabel runs: ${running[0]}`);
}

async function restart(places) {
    say(mabel.throughTray(places, ['menu', 'quit']));
    mabel.startFromStartMenu(places);
    await comesUp();
    await pluginsArrive();
    oneMabelRuns(places);
    say('quit from the tray, then started from the Start menu');
}

/** Waits for the newer version with nothing pressed, saying each thing Settings would show. */
async function updatesByItself(expected) {
    let last = '';
    const since = performance.now();
    await mabel.waitFor(
        `${FROM.version} to become ${expected} by itself`,
        async () => {
            const now = await mabel.askIfThere('/api/updates');
            if (!now) return false;
            const shown = `${now.installed}, ${now.status.kind}`;
            if (shown !== last) say(`Settings → Updates: ${shown}`);
            last = shown;
            if (now.installed === expected) return true;
            const stuck = stuckBecause(now.status);
            if (stuck) throw new Error(`the update waits for somebody: ${stuck}`);
            return false;
        },
        20 * MINUTE_MS,
    );
    say(`updated by itself in ${Math.round((performance.now() - since) / 1000)} s`);
}

async function updateFoldersSettle(places) {
    const at = name => fs.existsSync(path.join(places.app, 'update', name));
    await mabel.waitFor("the new version's trial to end", () => !at('trial'), MINUTE_MS);
    if (!at('previous')) throw new Error('the version before was not kept');
    if (at('failed') || at('put-back')) throw new Error('an update was put back');
    say('the trial ended well, and the version before is kept');
}

function nothingLost(before, after, when) {
    const lost = lostBetween(before, after);
    if (lost.length > 0) throw new Error(`${when}, lost:\n  ${lost.join('\n  ')}`);
    if (after.refused.length > 0)
        throw new Error(`${when}, plugins refused: ${JSON.stringify(after.refused)}`);
    if (!after.phoneGetsPage) throw new Error(`${when}, the phone isn't given the page`);
    say(`${when}, everything is there: ${JSON.stringify(inShort(after))}`);
}

async function uninstall(places) {
    mabel.uninstallMabel(places);
    await mabel.waitFor(
        'the uninstaller to leave',
        () =>
            mabel.versionInAppsList() === null &&
            !fs.existsSync(path.join(places.app, 'unins000.exe')) &&
            mabel.processesOf(places.app).length === 0,
        2 * MINUTE_MS,
    );
    const left = ['app', 'update', 'Mabel.cmd'].filter(name =>
        fs.existsSync(path.join(places.app, name)),
    );
    if (fs.existsSync(places.shortcut)) left.push('the Start menu entry');
    if (fs.existsSync(path.join(places.config, 'tls'))) left.push('the certificates');
    if (await mabel.askIfThere('/healthz')) left.push('something answering on the port');
    if (left.length > 0) throw new Error(`the uninstall left: ${left.join(', ')}`);
    if (!fs.existsSync(path.join(places.data, 'local-assets', DOOM.game)))
        throw new Error("a silent uninstall keeps the player's data, and the maps are gone");
    const folder = fs.existsSync(places.app) ? fs.readdirSync(places.app).join(', ') : 'gone';
    say(`uninstalled: no process, no Apps list entry, data kept; Mabel's folder: ${folder}`);
}

async function setUp(places, report) {
    mabel.installMabel(await downloadSetup(report));
    say(`installed with no question; the Apps list says ${mabel.versionInAppsList()}`);
    mabel.startAsFinishDoes(places);
    await comesUp();
    const open = await openPage(name => path.join(report, `${name}.png`));
    await mabel.waitFor(
        'the page to make this computer the primary device',
        async () => (await mabel.askMabel('/api/pairing')).main === 'pc',
        MINUTE_MS,
    );
    say('Mabel runs, its page is open in Edge, and this computer is the primary device');
    await pluginsArrive();
    return open;
}

async function main(report) {
    mabel.refuseOutsideActions(process.platform, process.env);
    fs.mkdirSync(report, { recursive: true });
    const places = mabel.placesOfMabel();
    if (fs.existsSync(places.app) || fs.existsSync(places.config))
        throw new Error('this account already has a Mabel');
    const expected = await newestPublished();
    say(`the newest published release is ${expected}`);

    const open = await setUp(places, report);
    const phone = await pairThePhone(places);
    await buildMaps(places);
    await setOneSwitch();
    await restart(places);

    await mabel.askMabel('/api/updates/switch', { on: true });
    const before = await lookAround(places, phone);
    const missing = missingFrom(before);
    if (missing.length > 0) throw new Error(`nothing to compare: ${missing.join('; ')}`);
    say(`before: ${JSON.stringify(inShort(before))}`);
    const build = await open.build();
    const loads = open.loads();
    await open.shot('before');

    await updatesByItself(expected);
    await updateFoldersSettle(places);
    oneMabelRuns(places);
    await becomesTheNewPage(open, build, 2 * MINUTE_MS);
    say(`the page left open became the new one by itself, in ${open.loads() - loads} load(s)`);
    nothingLost(before, await lookAround(places, phone), 'after the update');
    await open.shot('after');
    if (open.said.length > 0) say(`the page's own errors: ${JSON.stringify(open.said)}`);

    await restart(places);
    const again = await lookAround(places, phone);
    if (again.installed !== expected) throw new Error(`started as ${again.installed}`);
    nothingLost(before, again, 'after a restart of the new version');
    await open.browser.close();
    await uninstall(places);
    say(`done: ${FROM.version} became ${expected} by itself and nothing was lost`);
}

const [report] = process.argv.slice(2);
if (!report) throw new Error('usage: windows-path-published.mjs <report folder>');
await main(path.resolve(report));
/* the page, the live link and the browser may still hold handles: everything is checked by now */
process.exit(0);
