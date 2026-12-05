#!/usr/bin/env node
/*
 * Finds LiveSplit autosplitters for a game: leads for memory reads on closed-source builds
 * (.claude/rules/memory-offsets.md § Leads from LiveSplit). Lists every autosplitter whose game
 * name matches, with its script URLs and website; `--fetch <dir>` also downloads the scripts there
 * for reading. Scripts are reference only: most carry no licence, so never copy their code.
 *
 *   node tools/livesplit-lookup.mjs "doom 64"
 *   node tools/livesplit-lookup.mjs "quake ii" --fetch /tmp/leads
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const INDEX_URL =
    'https://raw.githubusercontent.com/LiveSplit/LiveSplit.AutoSplitters/master/LiveSplit.AutoSplitters.xml';

const { values, positionals } = parseArgs({
    options: { fetch: { type: 'string' } },
    allowPositionals: true,
});
const query = positionals.join(' ').trim().toLowerCase();
if (!query) {
    console.error('usage: node tools/livesplit-lookup.mjs <game name> [--fetch <dir>]');
    process.exit(1);
}

const all = (text, tag) =>
    [...text.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map(m => m[1]);
const one = (text, tag) => all(text, tag)[0];

const response = await fetch(INDEX_URL);
if (!response.ok) throw new Error(`LiveSplit index: HTTP ${response.status}`);
const xml = await response.text();
const entries = [...xml.matchAll(/<AutoSplitter>([\s\S]*?)<\/AutoSplitter>/g)].map(([, block]) => ({
    games: all(block, 'Game'),
    urls: all(block, 'URL'),
    type: one(block, 'Type'),
    website: one(block, 'Website'),
    description: one(block, 'Description'),
}));
const hits = entries.filter(e => e.games.some(g => g.toLowerCase().includes(query)));
if (hits.length === 0) {
    console.log(`No autosplitter for "${query}" among ${entries.length}.`);
    process.exit(0);
}

for (const hit of hits) {
    console.log(`\n${hit.games.join(' | ')}  (${hit.type ?? '?'})`);
    if (hit.description) console.log(`  ${hit.description}`);
    if (hit.website) console.log(`  site: ${hit.website}`);
    for (const url of hit.urls) console.log(`  script: ${url}`);
}

if (values.fetch) {
    fs.mkdirSync(values.fetch, { recursive: true });
    for (const url of hits.flatMap(h => h.urls)) {
        const file = path.join(values.fetch, path.basename(new URL(url).pathname));
        const r = await fetch(url);
        if (!r.ok) {
            console.error(`skip ${url}: HTTP ${r.status}`);
            continue;
        }
        fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
        console.log(`saved ${file}`);
    }
}
