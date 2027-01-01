/*
 * Whether a built sandbox script holds zod, and which import brought it (TEMPLATE-34). The sandbox
 * builds its schemas for nothing: the core validates every answer with its own copy, so a pack that
 * only uses the sdk's helpers and types should carry none.
 */
import path from 'node:path';

const ZOD = /node_modules[\\/]zod[\\/]/;
const KB = 1024;

/* the import chain from the script's entry to the first zod file that put code in the output, through
 * modules that put code there too (a module only kept by tree shaking didn't bring anything) */
function chainToZod(metafile, entry, kept) {
    const queue = [[entry]];
    const seen = new Set([entry]);
    while (queue.length) {
        const chain = queue.shift();
        const file = chain[chain.length - 1];
        for (const imp of metafile.inputs[file]?.imports ?? []) {
            /* zod's own entry file holds no code (it re-exports), so it is named before the kept test */
            if (ZOD.test(imp.path)) return chain;
            if (!kept.has(imp.path) || seen.has(imp.path)) continue;
            seen.add(imp.path);
            queue.push([...chain, imp.path]);
        }
    }
    return [];
}

/**
 * `{ bytes, line }` for an esbuild result with a metafile: how many bytes of the output are zod, and
 * one line saying so, naming the last two modules before zod (the importer that asked for it, and
 * the one that reached it).
 * `label`: what the line calls the file (`live.js`); `entry`: the metafile name of the generated entry.
 */
export function zodReport(metafile, { label, entry }) {
    const kept = new Map();
    for (const output of Object.values(metafile.outputs))
        for (const [file, { bytesInOutput }] of Object.entries(output.inputs))
            kept.set(file, (kept.get(file) ?? 0) + bytesInOutput);
    const keptFiles = new Set([...kept].filter(([, bytes]) => bytes > 0).map(([file]) => file));
    /* the entry itself may hold no code of its own, but it is where the chain starts */
    const entryFile = Object.keys(metafile.inputs).find(f => path.basename(f) === entry);
    let bytes = 0;
    for (const file of keptFiles) if (ZOD.test(file)) bytes += kept.get(file) ?? 0;
    if (!bytes) return { bytes, line: `zod is not in ${label}` };
    const kept2 = new Set([...keptFiles, entryFile]);
    const chain = entryFile === undefined ? [] : chainToZod(metafile, entryFile, kept2);
    const via = chain
        .filter(f => f !== entryFile)
        .slice(-2)
        .map(f => f.replace(/^(\.\.\/)+/, ''))
        .join(' > ');
    return {
        bytes,
        line: `zod is in ${label}: ${Math.round(bytes / KB)} KB, brought by ${via || 'an import we could not trace'}`,
    };
}
