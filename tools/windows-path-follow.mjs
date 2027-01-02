/*
 * Whether plugins follow a Mabel that updated itself (docs/specs/windows.md, WINDOWS-31; PLUGINS-98,
 * 101, and the lead's decision of 2027-01-01 on #1434). Nothing here touches Windows.
 */
import { isOlder } from './windows-path-judge.mjs';

/** The key an ask for this file reading carries, as Mabel makes it. */
export const fileAskKey = ({ folder, pattern, folderNames }) =>
    `files:${JSON.stringify(folderNames === undefined ? [folder, pattern] : [folder, pattern, folderNames])}`;

/** The files among what an update asks for: a yes names the lines its card listed (FILES-48). */
export const fileKeysOf = asks =>
    asks.map(({ key }) => key).filter(key => key.startsWith('files:'));

/* an ask for a game inside an emulator, as Mabel keys it: `memory:<game>:<build>#<name>@image:<sha1s>` */
const isGameAsk = ({ key }) => /^memory:.*@image:/.test(key);

/* the files one of a manifest's locations names: its list, or its types at the top and in each subfolder */
function patternsOf({ files, extensions, subfolders = [] }) {
    if (files) return files;
    const names = extensions?.map(extension => `*${extension}`) ?? ['*'];
    return ['', ...subfolders.map(subfolder => `${subfolder}/`)].flatMap(place =>
        names.map(name => `${place}${name}`),
    );
}

const filesOfLocation = location =>
    patternsOf(location).flatMap(pattern =>
        location.folders.map(folder =>
            fileAskKey({
                folder,
                pattern,
                folderNames: pattern.startsWith('*/') ? 'wide' : undefined,
            }),
        ),
    );

const downloadsOf = ({ downloads = [] }) =>
    downloads.map(({ url, sha256 }) => `download:${url}#${sha256}`);

const programsOf = ({ id: game, builds = [] }) =>
    builds
        .filter(({ kind }) => kind !== 'image')
        .map(({ id, name, gameCodeSha1 }) => `program:${game}:${id}:${name}:${gameCodeSha1 ?? ''}`);

/** What a player says yes to, read from a manifest itself and not through Mabel's own code, which is
 * what is being judged. */
export function consentsIn({ games, assets }) {
    const files = assets ? games.flatMap(({ inputs = [] }) => inputs.flatMap(filesOfLocation)) : [];
    return new Set([...files, ...games.flatMap(downloadsOf), ...games.flatMap(programsOf)]);
}

/** The folder and file lines, downloads and programs a newer version adds: with any, it waits for the
 * player's yes, and with none it installs by itself, new games in an emulator and all (the maintainer,
 * 2027-01-01, #1434). */
export function addedConsents(older, newer) {
    const had = consentsIn(older);
    return [...consentsIn(newer)].filter(consent => !had.has(consent));
}

/**
 * What the plugins did at the first check after the update. `before` are the plugins' manifests on the
 * list of the Mabel before, `pins` those on the new Mabel's own, `after` the plugins as Mabel lists
 * them, `reads` the keys of the files the version in use lists. What holds back an update that should
 * have installed, or asks for more than it adds, is `wrong`, told by its cause.
 */
export function firstCheck({ before, after, pins }) {
    const found = { arrived: [], waits: [], wrong: [] };
    for (const old of before) {
        const pin = pins.find(plugin => plugin.id === old.id);
        const now = after.find(plugin => plugin.id === old.id);
        if (!pin || !now) {
            found.wrong.push(`${old.id} is gone, or this Mabel's list doesn't hold it`);
            continue;
        }
        const highest = isOlder(old.version, pin.version) ? pin.version : old.version;
        if (isOlder(highest, now.version))
            found.wrong.push(`${old.id} went to ${now.version}, past ${highest}, without its day`);
        else if (highest !== old.version) judgeUpdate({ old, pin, now }, found);
    }
    return found;
}

function judgeUpdate({ old, pin, now }, found) {
    const adds = addedConsents(old, pin);
    const told = `${old.id} ${old.version} -> ${pin.version}`;
    if (now.version === pin.version) {
        if (adds.length > 0) found.wrong.push(`${told} came without a yes to ${adds.join('; ')}`);
        else found.arrived.push(told);
        return;
    }
    const games = now.pinAsks.filter(isGameAsk);
    const oldFiles = now.pinAsks.filter(({ key }) => now.reads.includes(key));
    const others = now.pinAsks.length - games.length - oldFiles.length;
    if (games.length > 0) found.wrong.push(`${told}: asks for ${games.length} new games`);
    if (oldFiles.length > 0)
        found.wrong.push(`${told}: asks for ${oldFiles.length} files the version in use lists`);
    if (adds.length > 0) {
        found.waits.push(`${told} adds ${adds.length}, asks for ${others}: ${adds.join('; ')}`);
        if (others !== adds.length)
            found.wrong.push(`${told} adds ${adds.length}, asks for ${others}`);
    } else if (others > 0) found.wrong.push(`${told} adds nothing, yet asks for ${others}`);
    else if (now.pinAsks.length === 0) found.wrong.push(`${told} did not come`);
}

/** The plugins still older than on this Mabel's own list, once every yes is given. */
export const behindTheList = (plugins, pins) =>
    plugins.flatMap(({ id, version }) => {
        const pin = pins.find(listed => listed.id === id);
        return pin && isOlder(version, pin.version) ? [`${id} ${version} -> ${pin.version}`] : [];
    });

const NAMED = /^\/([\w.-]+\/[\w.-]+)\/releases\/download\/v([\d.]+)\/manifest\.json$/;

/** The newest version GitHub named for each plugin in these requests: `latest` is a redirect to it, so
 * the last one asked for. `repos` is each plugin's id and its repository. */
export function namedNewest(requests, repos) {
    const named = {};
    for (const { pathname } of requests) {
        const [, repo, version] = NAMED.exec(pathname) ?? [];
        const plugin = repos.find(listed => listed.repo === repo);
        if (plugin) named[plugin.id] = version;
    }
    return named;
}

/**
 * What a check a day on did, by what GitHub named newest at that very check: an update that waited
 * installs when it is still the newest, and a release published meanwhile starts a day of its own
 * (PLUGINS-101). Nothing else moves, and no newer release goes unseen but one the list takes back
 * (`withdrawn`, versions by plugin id; `byHash`, the plugins it takes a zip back from by its hash, which
 * no request names). Every plugin is asked about but one that comes with Mabel.
 */
export function aDayOn({ before, after, named, withdrawn = {}, byHash = [] }) {
    const found = { came: [], startedAgain: [], wrong: [] };
    for (const old of before) {
        const now = after.find(plugin => plugin.id === old.id);
        const newest = named[old.id];
        if (!now) found.wrong.push(`${old.id} is gone`);
        else if (newest === undefined && !old.withMabel)
            found.wrong.push(`${old.id}: GitHub wasn't asked for its newest`);
        else judgeDay({ old, now, newest, takenBack: withdrawn[old.id] ?? [] }, found);
    }
    const maybeTakenBack = found.wrong.filter(wrong =>
        byHash.some(id => wrong.startsWith(`${id} `)),
    );
    for (const wrong of maybeTakenBack)
        found.wrong.push(
            `is that release taken back? The list takes a zip back by its hash alone ("withdrawn", known-plugins.json), which this check can't see: ${wrong}`,
        );
    return found;
}

function judgeDay({ old, now, newest, takenBack }, found) {
    const due = old.waiting?.automatic ? old.waiting.version : null;
    if (now.version !== old.version) {
        const told = `${old.id} ${old.version} -> ${now.version}`;
        const itsDay = now.version === due && newest === due && !takenBack.includes(due);
        if (itsDay) found.came.push(told);
        else found.wrong.push(`${told} without its day: ${due} was due, GitHub named ${newest}`);
        return;
    }
    judgeStill({ old, now, newest, due }, takenBack, found);
}

/* one at the version it was: what was due, or is newest, waits unless the list takes it back */
function judgeStill({ old, now, newest, due }, takenBack, found) {
    const waiting = now.waiting?.version ?? 'nothing';
    const isOut = newest !== undefined && !takenBack.includes(newest);
    if (isOut && isOlder(now.version, newest) && waiting !== newest) {
        found.wrong.push(`${old.id} ${now.version}: GitHub named ${newest}, yet ${waiting} waits`);
        return;
    }
    if (due === null || takenBack.includes(due)) return;
    const waits = `${old.id} ${due} was due, GitHub named ${newest}, ${waiting} waits`;
    if (isOut && isOlder(due, newest)) found.startedAgain.push(waits);
    else found.wrong.push(waits);
}

const movedBack = (time, byMs) => (typeof time === 'number' && time > 0 ? time - byMs : time);

/** Mabel's saved times as they would be had the computer been off for `byMs`: when each waiting zip
 * was first seen, and when the last check ended. */
export function asIfOff({ installed, checks }, byMs) {
    return {
        installed: {
            ...installed,
            plugins: Object.fromEntries(
                Object.entries(installed.plugins).map(([id, plugin]) => [
                    id,
                    plugin.pending
                        ? {
                              ...plugin,
                              pending: {
                                  ...plugin.pending,
                                  firstSeenAt: movedBack(plugin.pending.firstSeenAt, byMs),
                              },
                          }
                        : plugin,
                ]),
            ),
        },
        checks: {
            ...checks,
            lastCheckAt: movedBack(checks.lastCheckAt, byMs),
            lastSuccessAt: movedBack(checks.lastSuccessAt, byMs),
        },
    };
}
