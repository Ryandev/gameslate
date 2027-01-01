import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
    ActorNotesFileSchema,
    LocalManifestSchema,
    type BuiltGame,
    type Catalogue,
} from '../index.js';
import { ASSETS_MANIFEST } from './asset-writer.js';

/*
 * The maps and pictures a game's build left in a folder (`local-assets/<game>/`), as the count of the
 * full list reads them (docs/specs/game-support.md, SUPPORT-50). Read only.
 */

const PicturesSchema = z.object({ icons: z.array(z.string()), actors: z.array(z.string()) });

const readJsonFile = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The generated lists and notes, by file name; none when the build made none. */
function readNotes(dir: string): Map<string, unknown> {
    const folder = path.join(dir, 'notes');
    if (!fs.existsSync(folder)) return new Map();
    return new Map(
        fs
            .readdirSync(folder)
            .filter(name => name.endsWith('.json'))
            .map(name => [name, readJsonFile(path.join(folder, name))]),
    );
}

/** What is wrong with a folder of built maps, before any game is looked for in it. */
export const mapsDirProblem = (mapsDir: string | undefined): string | undefined =>
    mapsDir === undefined || fs.existsSync(mapsDir) ? undefined : `--maps: no folder at ${mapsDir}`;

/** The build of one game in a folder of built maps, one folder a game; undefined when it isn't there. */
export function findBuiltGame(
    mapsDir: string,
    { gameId, catalogue }: { gameId: string; catalogue: Pick<Catalogue, 'actorNotes'> },
): BuiltGame | undefined {
    const dir = path.join(mapsDir, gameId);
    if (!fs.existsSync(path.join(dir, 'manifest.json'))) return undefined;
    return readBuiltGame(dir, catalogue);
}

/** Reads a build's folder; throws on one that is no build, or that this sdk can't read. */
export function readBuiltGame(dir: string, catalogue: Pick<Catalogue, 'actorNotes'>): BuiltGame {
    const manifest = LocalManifestSchema.parse(readJsonFile(path.join(dir, 'manifest.json')));
    const pictures = PicturesSchema.parse(readJsonFile(path.join(dir, ASSETS_MANIFEST)));
    const lists = readNotes(dir);
    const actorFile = catalogue.actorNotes?.file;
    const actors = actorFile === undefined ? undefined : lists.get(path.basename(actorFile));
    return {
        locations: manifest.locations,
        sharedLayers: manifest.sharedLayers ?? [],
        icons: new Set(pictures.icons),
        actors: new Set(pictures.actors),
        /* not built is a game whose enemy list waits for its build, as the app takes it */
        actorNotes: actors === undefined ? null : ActorNotesFileSchema.parse(actors).actors,
        lists,
    };
}
