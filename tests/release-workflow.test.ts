import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * The release workflow's shape (docs/specs/updates.md, UPDATES-03, 06): where the release key can
 * be seen, and what the release carries. GitHub runs it only on a tag, so this reads the file.
 */

const TEXT = fs.readFileSync(
    path.join(import.meta.dirname, '..', '.github/workflows/release.yml'),
    'utf8',
);

/** A job's lines, from `  <name>:` to the next job. */
function job(name: string): string {
    const start = TEXT.indexOf(`\n  ${name}:\n`);
    if (start < 0) throw new Error(`no job ${name}`);
    const rest = TEXT.slice(start + 1);
    const next = rest.slice(1).search(/\n {2}[\w-]+:\n/);
    return next < 0 ? rest : rest.slice(0, next + 1);
}

/** A job's steps, each from its `- ` to the next. */
const steps = (jobText: string): string[] =>
    jobText
        .split(/\n {6}- /)
        .slice(1)
        .map(s => `- ${s}`);

/** The packages a tools script imports, following its relative imports (not `node:`). */
function packagesImported(file: string, seen = new Set<string>()): string[] {
    if (seen.has(file)) return [];
    seen.add(file);
    const text = fs.readFileSync(file, 'utf8');
    const specifiers = [
        ...text.matchAll(
            /^\s*import\s[^;]*?from\s+'([^']+)'|^\s*import\s+'([^']+)'|import\(\s*'([^']+)'\s*\)/gm,
        ),
    ].map(m => m[1] ?? m[2] ?? m[3] ?? '');
    return specifiers.flatMap(spec =>
        spec.startsWith('node:')
            ? []
            : spec.startsWith('.')
              ? packagesImported(path.resolve(path.dirname(file), spec), seen)
              : [`${spec} (${path.basename(file)})`],
    );
}

describe('release.yml', () => {
    it('UPDATES-03: a job that installs no packages runs only scripts that import none', () => {
        const jobs = [...TEXT.matchAll(/\n {2}([\w-]+):\n/g)].map(m => m[1] ?? '');
        const bare = jobs.filter(name => !job(name).includes('yarn install'));
        expect(bare).toEqual(expect.arrayContaining(['installer', 'sign']));
        for (const name of bare)
            for (const [, script] of job(name).matchAll(/run: node (tools\/[\w-]+\.mjs)/g))
                expect(
                    packagesImported(path.join(import.meta.dirname, '..', script ?? '')),
                    `${name}: ${script}`,
                ).toEqual([]);
    });
    it('UPDATES-03: installs every browser yarn verify’s ui:demo launches, before it runs', () => {
        const demo = fs.readFileSync(
            path.join(import.meta.dirname, '..', 'tools/ui-check-demo.mjs'),
            'utf8',
        );
        const engines = [...demo.matchAll(/\blaunch\((chromium|firefox|webkit)\)/g)].map(m => m[1]);
        expect(engines).toEqual(expect.arrayContaining(['chromium', 'webkit']));
        const build = steps(job('build'));
        const verify = build.findIndex(s => s.trim() === '- run: yarn verify');
        const install = build.findIndex(s => /^- run: yarn playwright install/.test(s));
        expect(install, 'a browser install step').toBeGreaterThanOrEqual(0);
        expect(install).toBeLessThan(verify);
        for (const engine of engines)
            expect(build[install], engine).toMatch(new RegExp(`\\b${engine}\\b`));
    });
    it('UPDATES-03: runs on a v* tag, reads the tag object for its notes, and refuses a tag that isn’t vX.Y.Z', () => {
        expect(TEXT).toMatch(/^on:\n {2}push:\n {4}tags: \['v\*'\]\n/m);
        const build = job('build');
        expect(build).toMatch(/fetch-depth: 0/);
        expect(build).toContain(
            'git fetch --force origin "refs/tags/$GITHUB_REF_NAME:refs/tags/$GITHUB_REF_NAME"',
        );
        expect(build).toContain("grep -Eqx 'v[0-9]+\\.[0-9]+\\.[0-9]+'");
        expect(build).toContain('node tools/release-manifest.mjs build --tag "$GITHUB_REF_NAME"');
        expect(build.indexOf('yarn verify')).toBeLessThan(build.indexOf('yarn package:windows'));
        /* a hash the build job prints is its dependencies' word, not one to approve on */
        expect(build).not.toContain('GITHUB_STEP_SUMMARY');
    });

    it('UPDATES-03: the hashes to compare before approving come from a job apart from the build, which the sign job waits for', () => {
        const vouch = job('vouch');
        expect(vouch).toMatch(/^ {4}needs: build$/m);
        expect(job('sign')).toMatch(/^ {4}needs: vouch$/m);
        /* nothing of the build's checked out, installed or run */
        expect(vouch).not.toMatch(/\b(yarn|npm|npx|corepack|setup-node|node|checkout)\b/);
        expect([...vouch.matchAll(/uses: ([\w-]+\/[\w-]+)@/g)].map(m => m[1])).toEqual([
            'actions/download-artifact',
        ]);
        for (const field of ['name', 'size', 'sha256'])
            expect(vouch).toContain(`test "$(jq -r .zip.${field} update-manifest.json)" = `);
        expect(vouch).toContain('sha256sum "$zip" update-manifest.json >> "$GITHUB_STEP_SUMMARY"');
        expect(vouch.indexOf('test "$(jq')).toBeLessThan(vouch.indexOf('GITHUB_STEP_SUMMARY'));
    });

    it('UPDATES-03: only the sign job, in the release environment, sees the key, in one step that runs the signer', () => {
        expect(TEXT.match(/secrets\.GAMESLATE_RELEASE_KEY/g)).toHaveLength(1);
        const sign = job('sign');
        expect(sign).toMatch(/^ {4}environment: release$/m);
        expect(sign).toContain('git merge-base --is-ancestor "$GITHUB_SHA" origin/main');
        const withKey = steps(sign).filter(s => s.includes('GAMESLATE_RELEASE_KEY'));
        expect(withKey).toHaveLength(1);
        expect(withKey[0]).not.toMatch(/uses:/);
        expect(withKey[0]).toMatch(
            /\n {8}run: node tools\/release-manifest\.mjs sign "\$RUNNER_TEMP\/release" --tag "\$GITHUB_REF_NAME"$/,
        );
        /* nothing installed, nothing but first-party actions */
        expect(sign).not.toMatch(/\b(yarn|npm|npx|corepack|setup-node)\b/);
        const actions = [...sign.matchAll(/uses: ([\w-]+\/[\w-]+)@/g)].map(m => m[1]);
        expect(new Set(actions)).toEqual(
            new Set(['actions/checkout', 'actions/download-artifact', 'actions/upload-artifact']),
        );
        /* the build job's files are data, outside the checkout */
        expect(sign).toMatch(/path: \$\{\{ runner\.temp \}\}\/release/);
        /* the step order: the main check before the key */
        expect(sign.indexOf('merge-base')).toBeLessThan(sign.indexOf('GAMESLATE_RELEASE_KEY'));
    });

    it('UPDATES-06: the release carries the zip, the manifest, the statement, their signatures and the tarball', () => {
        const publish = job('publish');
        /* and the installer, from the zip (INSTALLER-11) */
        expect(publish).toMatch(/needs: \[build, installer, sign\]/);
        for (const file of [
            '"gameslate-$v.tar.gz"',
            '"gameslate-$v.tar.gz.sha256"',
            '"GameSlate-$v-windows.zip"',
            '"GameSlate-$v-windows.zip.sha256"',
            'update-manifest.json',
            'update-manifest.json.sig',
            'release-key.json',
            'release-key.json.sig',
        ])
            expect(publish).toContain(file);
        expect(publish).toContain('test -f "release/$f" || { echo "missing release/$f"; exit 1; }');
        expect(publish).toContain('gh release create "$GITHUB_REF_NAME" release/*');
    });
});
