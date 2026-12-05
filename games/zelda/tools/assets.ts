import type { AssetList, AssetOutput, InputFile, InputPick } from '@gameslate/sdk';
import type { AssetExtractor } from '@gameslate/sdk/plugin';
import { MM_ACTOR_OBJECTS, OOT_ACTOR_OBJECTS } from './data/actor-tables.js';
import { iconFrom, iconPaths, type ZeldaGame } from './icons.js';
import { modelTriangles } from './display-list.js';
import { actorModel } from './model.js';
import { renderToken } from './token.js';
import { renderLayer } from './map-render.js';
import { buildMesh } from './mesh.js';
import { latin1, ZeldaResources } from './resources.js';
import {
    collisionSubfloor,
    entryDisplayLists,
    layerTasks,
    roomFiles,
    sceneDir,
    type Batch,
    type LayerTask,
} from './scene.js';
import { walkEntry } from './scene-walk.js';

/*
 * The Zelda ports' assets, built in the core's sandbox from the player's archives (oot.o2r /
 * mm.o2r and the texture packs in mods/). The port of tools/extract-zelda-local-assets.py goes
 * here piece by piece; until it's done, `gameslate extract-assets` still runs the Python for
 * everything else.
 */

const ICONS = 'icons';
const ACTOR = 'actor.';
const LAYER = 'layer.';
const REGISTRY = 'registry/manifest.json';

const archiveName = (game: ZeldaGame) => `${game}.o2r`;

function findArchive(inputs: readonly InputFile[], game: ZeldaGame): InputFile | undefined {
    return inputs.find(f => f.name === archiveName(game));
}

function buildIcons(resources: ZeldaResources, game: ZeldaGame): AssetOutput[] {
    const outputs: AssetOutput[] = [];
    for (const [item, at] of iconPaths(resources.base, game)) {
        const found = resources.read(at);
        const icon = found ? iconFrom(found.raw, found.fromMod) : null;
        if (!icon) continue;
        outputs.push({
            kind: 'image',
            id: item,
            purpose: 'icon',
            encoding: { format: 'webp', lossless: true },
            ...icon,
        });
    }
    return outputs;
}

const actorTable = (game: ZeldaGame) => (game === 'oot' ? OOT_ACTOR_OBJECTS : MM_ACTOR_OBJECTS);

/* One actor's map token (`actors/<slug>.webp`), drawn from its model in its idle pose. Each actor
 * is its own asset: its own time budget in the sandbox, and rebuilt only when it changes. */
function buildActor(resources: ZeldaResources, game: ZeldaGame, slug: string): AssetOutput[] {
    const entry = actorTable(game)[slug];
    if (!entry) throw new Error(`no actor ${slug}`);
    const model = actorModel(resources.base, entry[0], entry[1], game);
    const token = model && renderToken(resources, modelTriangles(resources, model));
    if (!token) return [];
    return [
        {
            kind: 'image',
            id: slug,
            purpose: 'actor',
            encoding: { format: 'webp', lossless: true },
            ...token,
        },
    ];
}

/* the registry's layers for this game (the core hands in its manifest); none without it */
function registryLayers(inputs: readonly InputFile[], game: ZeldaGame): LayerTask[] {
    const file = inputs.find(f => f.name === REGISTRY);
    if (!file) return [];
    return layerTasks(JSON.parse(latin1(file.read(0, file.size))), game);
}

/* A layer's triangle batches in drawing order: a whole scene's collision underlay first, then
 * each entry list's triangles, translucent batches last. */
function layerBatches(resources: ZeldaResources, task: LayerTask): Batch[] {
    const base = resources.base;
    const rooms = roomFiles(base, task.sceneKey, task.rooms);
    if (!rooms.length) return [];
    const dir = sceneDir(base, task.sceneKey) ?? `scenes/nonmq/${task.sceneKey}/`;
    const sceneAnyTex =
        [...base.paths()]
            .filter(p => p.startsWith(dir) && p.includes('Tex_') && !p.includes('TLUT'))
            .sort()[0] ?? null;
    const batches: Batch[] = [];
    if (task.wholeScene) {
        const sub = collisionSubfloor(base, task.sceneKey);
        if (sub.length) batches.push({ translucent: false, tris: sub });
    }
    const ctx = { res: resources, sceneAnyTex, words: new Map(), vertices: new Map() };
    for (const dl of entryDisplayLists(base, task, rooms)) {
        const batch = walkEntry(ctx, dl);
        if (batch) batches.push(batch);
    }
    /* stable: opaque before translucent, each in walk order */
    return [...batches.filter(b => !b.translucent), ...batches.filter(b => b.translucent)];
}

/* One map layer: its top-down render (`maps/<id>.webp`) and WebGL mesh with its atlas. */
function buildLayer(resources: ZeldaResources, task: LayerTask): AssetOutput[] {
    const batches = layerBatches(resources, task);
    if (!batches.length) return [];
    const band: [number, number] | null = task.yRange
        ? [task.yRange[0] - 45, task.yRange[1] + 45]
        : null;
    const outputs: AssetOutput[] = [];
    const mesh = buildMesh(resources, batches, band);
    if (mesh) {
        outputs.push(
            {
                kind: 'image',
                id: task.id,
                purpose: 'atlas',
                encoding: { format: 'webp', quality: 88 },
                ...mesh.atlas,
            },
            { kind: 'mesh', id: task.id, data: mesh.mesh, atlas: task.id },
        );
    }
    const render = renderLayer(resources, task, batches);
    if (render) {
        outputs.push({
            kind: 'image',
            id: task.id,
            purpose: 'map',
            encoding: { format: 'webp', quality: 88 },
            ...render,
        });
    }
    return outputs;
}

export function zeldaExtractor(game: ZeldaGame): AssetExtractor {
    /* one run's archives, opened once (their directories and path index are large) */
    let opened: { key: string; resources: ZeldaResources } | null = null;
    const resourcesFor = (inputs: readonly InputFile[], file: InputFile) => {
        /* the sandbox hands each call new file objects for the same files */
        const key = inputs.map(f => `${f.name}:${f.size}`).join('|');
        if (opened?.key !== key)
            opened = { key, resources: ZeldaResources.open(inputs, game, file) };
        return opened.resources;
    };
    return {
        listAssets(inputs: readonly InputFile[], _pick: InputPick): AssetList {
            if (!findArchive(inputs, game)) {
                return { assets: [], notes: [`no ${archiveName(game)} in these files`] };
            }
            return {
                assets: [
                    { id: ICONS, label: 'Item icons' },
                    ...Object.keys(actorTable(game))
                        .sort()
                        .map(slug => ({ id: `${ACTOR}${slug}`, label: `Token: ${slug}` })),
                    ...registryLayers(inputs, game).map(l => ({
                        id: `${LAYER}${l.id}`,
                        label: `Map: ${l.id}`,
                    })),
                ],
                notes: inputs.some(f => f.name === REGISTRY)
                    ? []
                    : ['no registry data for this game: its maps are not built'],
            };
        },
        buildAsset(id: string, inputs: readonly InputFile[]): AssetOutput[] {
            const file = findArchive(inputs, game);
            if (!file) throw new Error(`no ${archiveName(game)} in these files`);
            const resources = resourcesFor(inputs, file);
            if (id === ICONS) return buildIcons(resources, game);
            if (id.startsWith(ACTOR)) return buildActor(resources, game, id.slice(ACTOR.length));
            if (id.startsWith(LAYER)) {
                const task = registryLayers(inputs, game).find(
                    l => l.id === id.slice(LAYER.length),
                );
                if (!task) throw new Error(`no layer ${id}`);
                return buildLayer(resources, task);
            }
            throw new Error(`no asset ${id}`);
        },
    };
}
