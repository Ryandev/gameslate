/*
 * The steps of a player's path that both Windows path runs take (docs/specs/windows.md, WINDOWS-29,
 * 30): an installed Mabel set up with something of everything a player could lose, what it has before
 * and after an update, and its uninstall.
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { freedoom1Wad } from './freedoom-wad.mjs';
import { readZip } from './package-windows-tester.mjs';
import { lostBetween, missingFrom, stuckBecause } from './windows-path-judge.mjs';
import * as mabel from './windows-path-mabel.mjs';
import { becomesTheNewPage, openPage } from './windows-path-page.mjs';
import { pairByDigits, pairPhone, phoneGetsPage, whoIsPhone } from './windows-path-phone.mjs';

export const MINUTE_MS = 60_000;
/* `folder` as the plugin names it, and as Mabel offers it */
const DOOM = { plugin: 'idtech1', game: 'doom', folder: '~/Games/Doom/wads' };

const started = performance.now();
export const say = line =>
    console.log(
        `[${String(Math.round((performance.now() - started) / 1000)).padStart(5)} s] ${line}`,
    );

export const comesUp = () =>
    mabel.waitFor('Mabel to answer', () => mabel.askIfThere('/healthz'), 3 * MINUTE_MS);

/* why each plugin the installer chose hasn't come yet, as Mabel keeps it */
function whyNotYet() {
    const file = path.join(mabel.placesOfMabel().data, 'installed', 'installed.json');
    const { wanted } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Object.entries(wanted).map(([id, { reason }]) => `${id}: ${reason}`);
}

/** Every plugin the installer chose, here and loaded. Mabel tries one the network failed again by
 * itself (PLUGINS-63), so a failure is said once and waited out. */
export async function pluginsArrive() {
    const said = new Set();
    const list = await mabel.waitFor(
        "the installer's plugins to arrive",
        async () => {
            const now = await mabel.askIfThere('/api/plugins');
            if (now?.chosen === 'failed')
                for (const why of whyNotYet().filter(each => !said.has(each))) {
                    said.add(why);
                    say(`not here yet: ${why}`);
                }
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

/** `byDigits`: typed on the phone, in place of the link its camera reads. */
export async function pairThePhone(places, { byDigits = false } = {}) {
    const network = await mabel.askMabel('/api/network', { lan: true });
    const code = await mabel.askMabel('/api/pairing/add', {});
    const target = {
        address: new URL(network.addressLink).hostname,
        name: new URL(code.link).hostname,
        port: mabel.PORT,
        authority: fs.readFileSync(path.join(places.config, 'tls', 'authority.pem')),
    };
    const cookie = byDigits
        ? await pairByDigits(target, code.shortCode)
        : await pairPhone(target, code.link);
    const how = byDigits ? 'by its eight digits, a wrong one refused first' : 'by the link';
    say(`other devices let in; a stand-in phone paired ${how}, over the network address and https`);
    return { target, cookie };
}

/* Windows has no `unzip` */
const unzipHere = (zipFile, entry) => readZip(fs.readFileSync(zipFile)).get(entry);

async function buildMaps(places) {
    const folder = path.join(places.home, ...DOOM.folder.split('/').slice(1));
    fs.mkdirSync(folder, { recursive: true });
    const wad = await fetchFreedoom();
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
export async function lookAround(places, phone) {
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

export function oneMabelRuns(places) {
    const running = mabel.processesOf(places.app);
    if (running.length !== 1) throw new Error(`not one Mabel but: ${running.join('; ')}`);
    say(`one Mabel runs: ${running[0]}`);
}

export async function restart(places) {
    say(mabel.throughTray(places, ['menu', 'quit']));
    mabel.startFromStartMenu(places);
    await comesUp();
    await pluginsArrive();
    oneMabelRuns(places);
    say('quit from the tray, then started from the Start menu');
}

/** Waits for the newer version with nothing pressed, saying each thing Settings would show. */
export async function updatesByItself(from, expected) {
    let last = '';
    const since = performance.now();
    await mabel.waitFor(
        `${from} to become ${expected} by itself`,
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

export async function updateFoldersSettle(places) {
    const at = name => fs.existsSync(path.join(places.app, 'update', name));
    await mabel.waitFor("the new version's trial to end", () => !at('trial'), MINUTE_MS);
    if (!at('previous')) throw new Error('the version before was not kept');
    if (at('failed') || at('put-back')) throw new Error('an update was put back');
    say('the trial ended well, and the version before is kept');
}

export function nothingLost(before, after, when) {
    const lost = lostBetween(before, after);
    if (lost.length > 0) throw new Error(`${when}, lost:\n  ${lost.join('\n  ')}`);
    if (after.refused.length > 0)
        throw new Error(`${when}, plugins refused: ${JSON.stringify(after.refused)}`);
    if (!after.phoneGetsPage) throw new Error(`${when}, the phone isn't given the page`);
    say(`${when}, everything is there: ${JSON.stringify(inShort(after))}`);
}

/** Uninstalls it; nothing of it may run, answer or be listed after that. */
export async function removed(places) {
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
    const folder = fs.existsSync(places.app) ? fs.readdirSync(places.app).join(', ') : 'gone';
    say(`uninstalled: no process, no Apps list entry, Mabel's folder: ${folder}`);
}

/** `removed`, and the player's data is still there, as a silent uninstall leaves it. */
export async function uninstall(places) {
    await removed(places);
    if (!fs.existsSync(path.join(places.data, 'local-assets', DOOM.game)))
        throw new Error("a silent uninstall keeps the player's data, and the maps are gone");
    say('the built maps are kept');
}

/** Installs a Setup.exe and starts it: its page open, the installer's plugins here. */
export async function setUp(places, report, setup) {
    mabel.installMabel(setup);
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

/** Installs a Setup.exe and uses it as a player would, until it holds something of everything an
 * update could lose, with updates switched on. */
export async function setUpToUpdate(places, report, setup) {
    const open = await setUp(places, report, setup);
    const phone = await pairThePhone(places);
    await buildMaps(places);
    await setOneSwitch();
    await restart(places);
    await mabel.askMabel('/api/updates/switch', { on: true });
    const before = await lookAround(places, phone);
    const missing = missingFrom(before);
    if (missing.length > 0) throw new Error(`nothing to compare: ${missing.join('; ')}`);
    say(`before: ${JSON.stringify(inShort(before))}`);
    return { open, phone, before };
}

/** The update, with nobody touching anything, and everything still there after it. */
export async function updateKeepsAll(places, { open, phone, before }, { from, expected }) {
    const build = await open.build();
    const loads = open.loads();
    await open.shot('before');
    await updatesByItself(from, expected);
    await updateFoldersSettle(places);
    oneMabelRuns(places);
    await becomesTheNewPage(open, build, 2 * MINUTE_MS);
    say(`the page left open became the new one by itself, in ${open.loads() - loads} load(s)`);
    nothingLost(before, await lookAround(places, phone), 'after the update');
    await open.shot('after');
    if (open.said.length > 0) say(`the page's own errors: ${JSON.stringify(open.said)}`);
}

/** Stops where a Mabel is already installed, and off GitHub's own machines. */
export function onlyOnAnEmptyMachine() {
    mabel.refuseOutsideActions(process.platform, process.env);
    const places = mabel.placesOfMabel();
    if (fs.existsSync(places.app) || fs.existsSync(places.config))
        throw new Error('this account already has a Mabel');
    return places;
}

/** Fetched before anything stands in for GitHub; a later build of maps finds it in the cache. */
export const fetchFreedoom = () => freedoom1Wad(process.cwd(), {}, undefined, { unzip: unzipHere });
