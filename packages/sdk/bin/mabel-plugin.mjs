#!/usr/bin/env node
import path from 'node:path';
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import { buildPlugin } from '../build/build-plugin.mjs';
import { initPlugin, ourAddressNotice } from '../build/init-plugin.mjs';
import { REPOSITORY_REFUSED, writePluginQr } from '../build/plugin-qr.mjs';

/*
 * mabel-plugin build <pluginDir> --out <dir> [--tested-with <coreVersion> ...] [--release <dir>]
 *     Builds a plugin folder into what the Mabel core loads (see build/build-plugin.mjs).
 *     --release also writes the release zip, its .sha256 and the published manifest.json.
 * mabel-plugin init <dir> --id <id> [--name <name>]
 *     Scaffolds a new plugin repository: an example plugin, a sandbox test, CI.
 * mabel-plugin qr <pluginDir> [--out <file.svg>] [--check]
 *     Draws the QR code of the plugin's repository address (package.json "repository", exactly
 *     https://github.com/<owner>/<repo>) into docs/qr.svg, for the README and each release's page.
 *     --check draws nothing and exits 1 when the file isn't the code the address gives (PLUGINS-105).
 * mabel-plugin validate <builtDir> [--core-version <version>]
 *     Checks a built plugin exactly as the core does before running it: manifest, contract,
 *     hashes, then its live and asset code loaded in the core's own sandbox. Then the author's
 *     own checks, which the core doesn't refuse a plugin over: registry pins in a category their
 *     pack doesn't declare (src/host/validate.ts).
 * mabel-plugin verify <verify.json>
 *     Runs the game to a known moment (RetroArch on a save state) and checks what a local
 *     Mabel daemon reports, and the emulator's own memory reads, against the file.
 * mabel-plugin addresses <spec.json> [--out <file.ts>]
 *     A game's address table from its decompilation: symbols from its maps, struct offsets,
 *     sizes and constants from a clang probe against its headers (src/host/addresses.ts).
 * mabel-plugin open-list <gamesDir> --built <builtDir> [--maps <dir>] [--game <id>] [--all]
 *     What a game doesn't have yet, feature by feature and by name: start here to flesh one out.
 *     --maps is a folder of built maps, one folder a game; --all names every missing thing. Exits 1
 *     when a record marks something higher than the code finds.
 * mabel-plugin names <map or symbol file> …
 *     Triage before writing a reader: how many symbols name the game, and its named globals.
 * mabel-plugin overlap <sourcesDir> <file> … [--words 6]
 *     Our guide text against the walkthroughs it was checked with (private/, never committed):
 *     lists every run of 6+ shared words to reword, and exits 1 while any is left.
 * mabel-plugin overlap <sourcesDir> <file> … --paraphrase
 *     Instead: each sentence that follows a source sentence with its words swapped (0.6+ of its
 *     content words, 4+, in one source sentence), for a person to read. Noisy; never fails.
 * mabel-plugin overlap <sourcesDir> <file> … --order
 *     Instead: each passage that tells a source passage's points in the source's order (the longest
 *     common subsequence of content words, 0.6+), for a person to read. A list; never fails.
 */
const { values, positionals } = parseArgs({
    options: {
        out: { type: 'string' },
        release: { type: 'string' },
        'tested-with': { type: 'string', multiple: true },
        'core-version': { type: 'string' },
        id: { type: 'string' },
        name: { type: 'string' },
        readme: { type: 'string' },
        built: { type: 'string' },
        write: { type: 'boolean' },
        check: { type: 'boolean' },
        words: { type: 'string' },
        paraphrase: { type: 'boolean' },
        order: { type: 'boolean' },
        maps: { type: 'string' },
        game: { type: 'string' },
        all: { type: 'boolean' },
        repository: { type: 'string' },
    },
    allowPositionals: true,
});
const [command, dir] = positionals;
const USAGE = [
    'usage: mabel-plugin init <dir> --id <id> [--name <name>] [--repository https://github.com/<owner>/<repo>]',
    '       mabel-plugin build <pluginDir> --out <dir> [--tested-with <version>] [--release <dir>]',
    '       mabel-plugin qr <pluginDir> [--out <file.svg>] [--check]',
    '       mabel-plugin validate <builtDir> [--core-version <version>]',
    '       mabel-plugin verify <verify.json>',
    '       mabel-plugin addresses <spec.json> [--out <file.ts>]',
    '       mabel-plugin support <gamesDir> [--readme README.md] [--built <builtDir> [--maps <dir>]] [--write]',
    "       mabel-plugin move-support <gamesDir>   moves each README's support YAML into its support.json",
    '       mabel-plugin open-list <gamesDir> --built <builtDir> [--maps <dir>] [--game <id>] [--all]',
    '       mabel-plugin names <map or symbol file> …   does the decomp name the game? (triage)',
    '       mabel-plugin overlap <sourcesDir> <file> … [--words 6]   shared runs to reword (sources from 3+ sites)',
    '       mabel-plugin overlap <sourcesDir> <file> … --paraphrase   sentences that follow a source sentence, to read',
    '       mabel-plugin overlap <sourcesDir> <file> … --order   passages that retell a source in its order, to read',
].join('\n');

/* Every file to check is read before any is checked, so a file that can't be read is named (one
 * line each, exit 2) and no check passes text it never read (#633). */
function readCheckedFiles(files, problems, fileProblem) {
    const texts = new Map();
    for (const file of files) {
        try {
            const text = fs.readFileSync(file, 'utf8');
            const problem = fileProblem(file, file, text);
            if (problem) problems.push(problem);
            else texts.set(file, text);
        } catch (error) {
            if (error?.code === 'ENOENT') problems.push(`overlap: no such file: ${file}`);
            else if (error?.code === 'EISDIR' || error?.code === 'EACCES')
                problems.push(`overlap: not a readable file: ${file}`);
            else throw error;
        }
    }
    if (problems.length > 0) {
        console.error(problems.join('\n'));
        process.exit(2);
    }
    return texts;
}

if (command === 'overlap' && dir && positionals.length > 2) {
    const {
        findSharedRuns,
        findParaphrases,
        formatParaphrase,
        findOrderRetellings,
        formatOrderRetelling,
        rankOrderRetellings,
        sourcesWithFewSentences,
        ORDER_MISSES,
        OVERLAP_MIN_WORDS,
        MIN_SOURCE_SITES,
        sourceSites,
        isCodeFile,
        fileProblem,
        comparing,
        paraphraseClosing,
        SAME_ORDER_MISSED,
    } = await import('../lib/host/index.js');
    const minWords = values.words ? Number(values.words) : OVERLAP_MIN_WORDS;
    if (!Number.isInteger(minWords) || minWords < 2)
        throw new Error(`--words ${values.words}: a whole number, 2 or more`);
    const sources = new Map();
    const refused = [];
    for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const full = path.join(entry.parentPath, entry.name);
        const body = fs.readFileSync(full, 'utf8');
        /* a PDF read as text filled the memory (OVERLAP-18): named with the files that can't be read */
        const problem = fileProblem(full, entry.name, body);
        if (problem) refused.push(problem);
        else sources.set(path.relative(dir, full), body);
    }
    if (sources.size === 0 && refused.length === 0)
        throw new Error(`${dir}: no source files to check against`);
    const texts = readCheckedFiles(positionals.slice(2), refused, fileProblem);
    let total = 0;
    if (values.order) {
        for (const name of sourcesWithFewSentences(sources))
            console.log(
                `warning: ${name} has very few whole sentences (a scan with its columns mixed together?): it proves nothing in any mode`,
            );
        const listed = [];
        for (const file of positionals.slice(2)) {
            for (const c of findOrderRetellings(texts.get(file), sources, isCodeFile(file)))
                listed.push({ ...c, file });
        }
        for (const c of rankOrderRetellings(listed)) console.log(formatOrderRetelling(c.file, c));
        console.log(
            `${listed.length} passage(s) to read in order against ${sources.size} source file(s); ${ORDER_MISSES}`,
        );
        process.exit(0);
    }
    if (values.paraphrase) {
        const files = positionals.slice(2);
        for (const [at, file] of files.entries()) {
            console.error(comparing(file, at + 1, files.length));
            for (const c of findParaphrases(texts.get(file), sources, isCodeFile(file))) {
                total++;
                console.log(formatParaphrase(file, c));
            }
        }
        console.log(
            paraphraseClosing({ listed: total, texts: files.length, sources: sources.size }),
        );
        console.log(`note: ${SAME_ORDER_MISSED}`);
        process.exit(0);
    }
    for (const file of positionals.slice(2)) {
        for (const run of findSharedRuns(texts.get(file), sources, minWords, isCodeFile(file))) {
            total++;
            console.log(`${file}:${run.line}: "${run.words}" (${run.sources.join(', ')})`);
        }
    }
    const sites = sourceSites(sources.keys());
    console.log(
        `${total} shared run(s) of ${minWords}+ words against ${sources.size} source file(s) from ${sites.length} site(s): ${sites.join(', ')}`,
    );
    console.log(`note: ${SAME_ORDER_MISSED}`);
    const fewSites = sites.length < MIN_SOURCE_SITES;
    if (fewSites)
        console.log(
            `too few sites: a guide is written from at least ${MIN_SOURCE_SITES} independent sites (sources/<site>/… or <site>-<page>.txt), so their facts can be checked against each other`,
        );
    process.exitCode = total > 0 || fewSites ? 1 : 0;
} else if (command === 'build' && dir && values.out) {
    const built = await buildPlugin({
        srcDir: path.resolve(dir),
        outDir: path.resolve(values.out),
        testedWith: values['tested-with'] ?? [],
        release: values.release ? path.resolve(values.release) : undefined,
    });
    console.log(`built ${built.id} ${built.version} -> ${values.out}`);
    if (values.release) console.log(`release (zip, .sha256, manifest.json) -> ${values.release}`);
} else if (command === 'init' && dir && values.id) {
    const { SDK_API } = await import('../lib/index.js');
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const declared = initPlugin({
        dir: path.resolve(dir),
        id: values.id,
        name: values.name ?? values.id,
        sdkApi: SDK_API,
        sdkVersion: pkg.version,
        coreVersion: values['core-version'] ?? pkg.mabel.testedCore,
        ...(values.repository ? { repository: values.repository } : {}),
    });
    if (!values.repository) console.log(ourAddressNotice(values.id));
    console.log(
        `created ${dir} (a git repository, its files staged): cd ${dir} && yarn install && yarn run check`,
    );
    console.log(
        declared
            ? `.mailmap declares ${declared.name} <${declared.email}> (your git config) as the identity commits may use; it is published with the repository. Add anyone else who commits.`
            : '.mailmap declares no one but Claude: git has no user.name and user.email, so set them and add yourself to .mailmap, or every commit is refused by the identity check.',
    );
} else if (command === 'qr' && dir) {
    try {
        const { file, state } = writePluginQr({
            dir: path.resolve(dir),
            out: values.out,
            check: values.check,
        });
        console.log(`${file}: ${state}`);
        process.exit(state === 'stale' ? 1 : 0);
    } catch (error) {
        /* Reported: the fixed sentence for a repository field of another form, exit 1. */
        if (error instanceof Error && error.message === REPOSITORY_REFUSED) {
            console.error(`qr: ${error.message}`);
            process.exit(1);
        }
        throw error;
    }
} else if (command === 'validate' && dir) {
    const { validatePlugin } = await import('../lib/host/index.js');
    const { report, problems } = await validatePlugin(path.resolve(dir), {
        coreVersion: values['core-version'],
        log: line => console.error(line),
    });
    for (const line of report) console.log(line);
    for (const p of problems) console.error(p);
    process.exit(problems.length ? 1 : 0);
} else if (command === 'verify' && dir) {
    const { expandEnv, runVerify, VerifySpecSchema } = await import('../lib/host/index.js');
    const { verifyEffects } = await import('../build/verify-effects.mjs');
    const file = path.resolve(dir);
    const spec = VerifySpecSchema.parse(
        expandEnv(JSON.parse(fs.readFileSync(file, 'utf8')), process.env),
    );
    const result = await runVerify(spec, verifyEffects(path.dirname(file)));
    console.log(result.ok ? `${spec.game}: verified` : `${spec.game}: NOT verified`);
    for (const p of result.problems) console.log(`  ${p}`);
    for (const s of result.screenshots) console.log(`  screenshot: ${s}`);
    process.exit(result.ok ? 0 : 1);
} else if (command === 'addresses' && dir) {
    const { addressModule, AddressSpecSchema, buildAddressTable, expandEnv } =
        await import('../lib/host/index.js');
    const { execFileSync } = await import('node:child_process');
    const os = await import('node:os');
    const specFile = path.resolve(dir);
    const spec = AddressSpecSchema.parse(
        expandEnv(JSON.parse(fs.readFileSync(specFile, 'utf8')), process.env),
    );
    const decomp = path.resolve(path.dirname(specFile), spec.decomp);
    const table = buildAddressTable(spec, {
        read: file => fs.readFileSync(path.join(decomp, file), 'utf8'),
        compile: source => {
            /* the probe holds decomp text (sourceTypes): it never outlives the compile */
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-probe-'));
            try {
                const probe = path.join(dir, 'probe.c');
                fs.writeFileSync(probe, source);
                const stubs = path.join(dir, 'stubs');
                for (const h of spec.stubHeaders) {
                    fs.mkdirSync(path.dirname(path.join(stubs, h)), { recursive: true });
                    fs.writeFileSync(
                        path.join(stubs, h),
                        '/* stub: generated by the decomp build */\n',
                    );
                }
                /* after the decomp's own include paths: a real header wins over a stub */
                const args = [
                    ...spec.clang.args,
                    ...(spec.stubHeaders.length ? ['-idirafter', stubs] : []),
                ];
                return execFileSync(spec.clang.binary, [...args, '-S', '-o', '-', probe], {
                    cwd: decomp,
                    encoding: 'utf8',
                    maxBuffer: 64 * 1024 * 1024,
                });
            } finally {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        },
    });
    const commit = (() => {
        try {
            return execFileSync('git', ['-C', decomp, 'rev-parse', '--short', 'HEAD'], {
                encoding: 'utf8',
            }).trim();
        } catch {
            return 'not a git checkout';
        }
    })();
    const provenance = [
        `Addresses from the ${path.basename(decomp)} decompilation (commit ${commit}), by`,
        `mabel-plugin addresses ${path.basename(specFile)}:`,
        `- symbols from ${spec.symbolFiles.join(', ')}${spec.subtract ? `, less 0x${spec.subtract.toString(16)} (another revision)` : ''};`,
        `- offsets, sizes and constants from a probe of ${spec.includes.join(', ') || 'no headers'},`,
        ...spec.sourceTypes.map(s => `  with ${s.types.join(', ')} lifted from ${s.file},`),
        `  compiled by ${spec.clang.binary} ${spec.clang.args.filter(a => !a.startsWith('-I')).join(' ')}.`,
    ].join('\n');
    const text = addressModule(table, provenance);
    if (values.out) fs.writeFileSync(path.resolve(values.out), text);
    else process.stdout.write(text);
} else if (command === 'support' && dir) {
    const { checkPluginSupport } = await import('../lib/host/index.js');
    const topReadmePath = path.resolve(values.readme ?? 'README.md');
    const { entries, problems, reads, unchecked } = await checkPluginSupport({
        gamesDir: path.resolve(dir),
        topReadmePath,
        builtDir: values.built ? path.resolve(values.built) : undefined,
        mapsDir: values.maps ? path.resolve(values.maps) : undefined,
        coreVersion: values['core-version'],
        write: Boolean(values.write),
        log: line => console.error(line),
    });
    for (const line of [...reads, ...unchecked]) console.error(line);
    for (const p of problems) console.error(`refused: ${p}`);
    if (problems.length === 0) {
        console.log(
            `support docs OK (${entries.length} games -> ${path.relative(process.cwd(), topReadmePath) || path.basename(topReadmePath)})`,
        );
    }
    process.exit(problems.length ? 1 : 0);
} else if (command === 'move-support' && dir) {
    const { moveSupportToFiles } = await import('../lib/host/index.js');
    const { moved, kept, skipped, toFill, problems } = moveSupportToFiles({
        gamesDir: path.resolve(dir),
    });
    for (const id of moved)
        console.log(`moved ${id}: support.json written, README's YAML replaced`);
    for (const id of kept)
        console.log(`kept ${id}: support.json already exists, README left alone`);
    for (const id of skipped)
        console.log(`skipped ${id}: its README has no YAML at the top, nothing to move`);
    for (const id of toFill)
        console.log(`to be filled in: ${id} is partial, with an empty note for players`);
    for (const p of problems) console.error(`refused: ${p}`);
    process.exit(problems.length ? 1 : 0);
} else if (command === 'open-list' && dir && values.built) {
    const { openLists } = await import('../lib/host/index.js');
    const result = await openLists({
        gamesDir: path.resolve(dir),
        builtDir: path.resolve(values.built),
        mapsDir: values.maps ? path.resolve(values.maps) : undefined,
        game: values.game,
        isWhole: Boolean(values.all),
        coreVersion: values['core-version'],
        log: line => console.error(line),
    });
    if ('problem' in result) {
        console.error(`refused: ${result.problem}`);
        process.exit(1);
    }
    console.log(result.lines.join('\n'));
    /* set, not exited with: a long list still reaches a pipe whole */
    if (result.isTooHigh) process.exitCode = 1;
} else if (command === 'names' && dir) {
    const { parseSymbolFile, triageNames } = await import('../lib/host/index.js');
    const symbols = new Map(
        positionals.slice(1).flatMap(f => [...parseSymbolFile(fs.readFileSync(f, 'utf8'))]),
    );
    const { placeholders, library, game } = triageNames(symbols);
    console.log(
        `${symbols.size} symbols: ${game.length} name the game, ${placeholders} placeholders (func_/D_), ${library} library`,
    );
    const globals = game.filter(n => /^g[A-Z_]/.test(n));
    console.log(`globals (g…): ${globals.length ? globals.slice(0, 60).join(' ') : 'none'}`);
    if (globals.length === 0)
        console.log("No named globals: read the skill's first pitfall before writing a reader.");
} else {
    console.error(USAGE);
    process.exit(1);
}
