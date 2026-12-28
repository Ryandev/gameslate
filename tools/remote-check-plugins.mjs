/*
 * The unreleased plugin builds a remote demo runs over (GAMESLATE_LOCAL_PLUGINS; REMOTE-32, 33):
 * how they cross from the laptop to the PC's runner. One line of JSON on the run's stdin, after
 * the WebKit token: `[{ id, files: [{ path, base64 }] }]`. It can only say plain files at plain
 * paths, so nothing here has to defend against a tar's links, and it lives in the runner's memory
 * until the run's turn comes: a run that never starts leaves nothing on the PC.
 *
 * The runner writes them into the run's own releases folder, which the demo's sandbox already sees
 * read-only and the run's cleanup removes; the build there installs them over the pins as it does
 * on the laptop (tools/local-plugins.mjs). No node_modules on the PC: checked by hand, not zod.
 */
import fs from 'node:fs';
import path from 'node:path';

/* the variable the build reads (scripts/fetch-presets.mjs) */
export const LOCAL_PLUGINS_ENV = 'GAMESLATE_LOCAL_PLUGINS';
/* a built plugin is 1 to 4 MB (2026-12-28): this is room for all of them, not a target */
export const MAX_PLUGINS_BYTES = 64 * 1024 * 1024;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/* no segment starts with a dot: no `..`, and no .env or .git a build never writes */
const FILE_PATH = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function checkFile(id, file) {
    if (typeof file?.path !== 'string' || !FILE_PATH.test(file.path))
        throw new Error(`plugin ${id}: the file name ${JSON.stringify(file?.path)} is refused`);
    if (typeof file.base64 !== 'string' || !BASE64.test(file.base64))
        throw new Error(`plugin ${id}: ${file.path} isn't base64`);
    return { path: file.path, base64: file.base64 };
}

/** The builds a line holds, each checked; throws on anything else. */
export function parsePlugins(text) {
    let sent;
    try {
        sent = JSON.parse(text);
    } catch (e) {
        /* Rethrown without the parser's message, which quotes the text; a cut-off send lands here */
        throw new Error("the plugin builds sent aren't whole", { cause: e });
    }
    if (!Array.isArray(sent) || sent.length === 0) throw new Error('no plugin builds were sent');
    const seen = new Set();
    return sent.map(plugin => {
        const id = plugin?.id;
        if (typeof id !== 'string' || !ID.test(id))
            throw new Error(`the plugin id ${JSON.stringify(id)} is refused`);
        if (seen.has(id)) throw new Error(`plugin ${id} is named twice`);
        seen.add(id);
        if (!Array.isArray(plugin.files)) throw new Error(`plugin ${id} has no files`);
        return { id, files: plugin.files.map(file => checkFile(id, file)) };
    });
}

/** Where run `runId`'s builds go: inside its releases folder, read-only to its sandbox. */
const pluginsDir = (layout, runId) => path.join(layout.runPresets(runId), 'local');

/** What the demo step's environment names them by (nothing for a demo on the pins). */
export function pluginsEnv(layout, { runId, plugins }) {
    if (plugins === undefined) return {};
    const dirs = plugins.map(({ id }) => path.join(pluginsDir(layout, runId), id));
    return { [LOCAL_PLUGINS_ENV]: dirs.join(':') };
}

/** Writes the run's builds, once its releases folder is made (stagePresets). */
export function stagePlugins(layout, { runId, plugins }) {
    for (const { id, files } of plugins ?? [])
        for (const file of files) {
            const to = path.join(pluginsDir(layout, runId), id, file.path);
            fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
            /* wx: a path twice is refused, never the last one winning */
            fs.writeFileSync(to, Buffer.from(file.base64, 'base64'), { mode: 0o600, flag: 'wx' });
        }
}

/** All `stream` sends, as text; throws once it passes `maxBytes`. */
export async function readAll(stream, maxBytes = MAX_PLUGINS_BYTES * 2) {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of stream) {
        bytes += chunk.length;
        if (bytes > maxBytes) throw new Error(`more than ${maxBytes} bytes were sent`);
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
}
