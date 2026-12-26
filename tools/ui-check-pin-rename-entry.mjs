/*
 * The pin-rename check's page, drawn offline (MAP-436): the real MapPinButton to markup, once for a
 * pin as the registry names it (drawn with its picture) and once as a pack's rule renames it
 * (drawn with its category's glyph). Split from ui-check-pin-rename.mjs so a test can draw it
 * without a browser.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const ENTRY = `
import { renderToStaticMarkup } from 'react-dom/server';
import { MapPinButton } from './packages/web/src/map/MapPins.tsx';
import { actorLabelToSlug } from '@gameslate/sdk';
import { pinTokenUrl } from './packages/web/src/map/MapMarkers.tsx';

const PICTURE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="red"/></svg>');
const noop = () => undefined;
const art = {
    gameId: 'g', actors: new Set([actorLabelToSlug('Boss Key Chest'), actorLabelToSlug('Chest')]), icons: new Set(), imageExt: 'webp',
    gameState: null, pinRules: [], activeObjectives: [],
};

/** one pin as the Map draws it: the registry's name and picture, or the rule's name and the glyph */
export function pinAs(renamed) {
    const lm = renamed
        ? { id: 'p', label: 'Chest', ownLabel: 'Boss Key Chest', world: [0, 0, 0], category: 'chests' }
        : { id: 'p', label: 'Boss Key Chest', world: [0, 0, 0], category: 'chests' };
    const url = pinTokenUrl(art, { id: lm.id, kind: 'poi', label: lm.label, ownLabel: lm.ownLabel });
    return renderToStaticMarkup(
        <MapPinButton lm={lm} label={lm.label} kind="poi" left="40%" top="40%"
            tokenUrl={url === null ? null : PICTURE}
            isSpotlighted={false} done={{ done: false, auto: false, manual: false }} doneWord="Opened"
            onOpen={noop} glyph={{ glyph: 'item', role: 'item' }} />,
    );
}
`;

/** `dir` is where the bundle is written, and must sit inside the repo so its requires resolve. */
export async function drawn(dir = path.join(ROOT, '.harness')) {
    const out = await build({
        stdin: {
            contents: ENTRY,
            resolveDir: ROOT,
            loader: 'tsx',
            sourcefile: 'pin-rename-entry.tsx',
        },
        bundle: true,
        write: false,
        format: 'cjs',
        platform: 'node',
        jsx: 'automatic',
        loader: { '.svg': 'dataurl', '.png': 'dataurl' },
        logLevel: 'silent',
    });
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `pin-rename-entry-${process.pid}-${randomUUID()}.cjs`);
    fs.writeFileSync(file, out.outputFiles[0].text);
    try {
        return createRequire(import.meta.url)(file);
    } finally {
        fs.rmSync(file, { force: true });
    }
}
