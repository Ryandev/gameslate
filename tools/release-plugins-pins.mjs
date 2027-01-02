/*
 * The pin half of `yarn release-plugins`: what pinning is given, what is checked after it, what is
 * put back when it is wrong (RELPLUG-04, RELPLUG-07), and what a first release leaves to write by
 * hand (RELPLUG-13, RELPLUG-15).
 */
import path from 'node:path';
import { parseFirst } from './pin-plugin.mjs';
import { mapsProblemOf, mapsStop } from './release-maps.mjs';

const MANIFEST = 'plugin/manifest.json';
/* what pinning writes: anything uncommitted here before a release starts is someone else's pin */
export const INDEX_PATH = 'packages/daemon/src/install/known-plugins.json';

/* `--first <id>=<owner>/<repo>` into `firsts` (RELPLUG-13) */
export function addFirst(firsts, given, usage) {
    const [id, repo] = parseFirst(given, usage);
    if (firsts.has(id)) throw new Error(`"${id}" is named twice`);
    firsts.set(id, repo);
}

/* the releases, each with the repo `--first` gave it; one named for a plugin not released is refused */
export function withFirsts(releases, firsts, usage) {
    for (const id of firsts.keys())
        if (!releases.some(release => release.id === id))
            throw new Error(`--first names "${id}", which is not released here. ${usage}`);
    return releases.map(release =>
        firsts.has(release.id) ? { ...release, first: firsts.get(release.id) } : release,
    );
}

/* what `pin-plugin.mjs` is given for these releases: a first one names its repo (RELPLUG-14) */
export const pinWordsOf = (repos, released) => [
    ...repos
        .filter(
            repo => repo.first !== undefined && released.some(release => release.id === repo.id),
        )
        .flatMap(repo => ['--first', `${repo.id}=${repo.first}`]),
    ...released.map(release => `${release.id}@${release.version}`),
];

/* a first release's own files the tool doesn't write (RELPLUG-15) */
export function sayHandLines(firsts, log) {
    if (firsts.length === 0) return;
    const ids = firsts.map(repo => repo.id).join(', ');
    const names = firsts.map(repo => repo.slug.split('/')[1]).join(', ');
    log(
        `still to write by hand: the line for ${ids} in README.md's list of plugins, and ${names} in CLAUDE.md's list of plugin repos`,
    );
}

/* a first release's manifest must be the plugin's own (RELPLUG-13): the copy the core keeps is made from it */
export function checkFirstManifest({ id, dir }, readFile) {
    const { id: named } = JSON.parse(readFile(path.join(dir, MANIFEST)));
    if (named !== id) throw new Error(`${id}: ${MANIFEST} names "${named}", not "${id}"`);
}

/* Pins the releases, then holds what each said of its maps to the manifests (RELPLUG-04): the
 * pinned copy from before and the one pinning wrote. A problem puts the pin files back as they were
 * and stops before the pin commit, saying what stays released and what to do (RELPLUG-07). */
export function pinAndCheckMaps(
    { released, pins, maps, repos },
    { must, readFile, writeFile, removeFile, log, coreDir },
) {
    const copyOf = id => path.join(coreDir, 'tests', 'fixtures', 'plugin-manifests', `${id}.json`);
    const touched = [
        path.join(coreDir, 'plugins.lock.json'),
        path.join(coreDir, INDEX_PATH),
        ...released.map(release => copyOf(release.id)),
    ];
    /* a first release has no copy before, so nothing to compare and nothing to put back */
    const isFirst = id => repos.find(repo => repo.id === id)?.first !== undefined;
    const before = touched.map((file, at) =>
        at >= 2 && isFirst(released[at - 2]?.id) ? undefined : readFile(file),
    );
    const previous = released.map(release =>
        isFirst(release.id) ? undefined : JSON.parse(readFile(copyOf(release.id))),
    );
    must('pinning', 'node', ['tools/pin-plugin.mjs', ...pins], coreDir);
    const stops = released.flatMap((release, at) => {
        const was = previous[at];
        const problem =
            was === undefined
                ? null
                : mapsProblemOf({
                      id: release.id,
                      previous: was,
                      next: JSON.parse(readFile(copyOf(release.id))),
                      declared: maps.filter(declared => declared.id === release.id),
                  });
        const dir = repos.find(repo => repo.id === release.id)?.dir ?? '';
        const files = [
            'plugins.lock.json',
            INDEX_PATH,
            `tests/fixtures/plugin-manifests/${release.id}.json`,
        ];
        return problem ? [mapsStop({ ...release, problem, dir, files })] : [];
    });
    if (stops.length === 0) return;
    touched.forEach((file, at) => {
        const text = before[at];
        if (text === undefined) removeFile(file);
        else writeFile(file, text);
    });
    log('the pins written by this run are put back; none of this run was committed in the core');
    throw new Error(stops.join('\n\n'));
}
