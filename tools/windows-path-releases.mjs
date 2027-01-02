/*
 * The published releases a Windows run starts from (docs/specs/windows.md, WINDOWS-29, 32), each by the
 * sha256 of its Setup, so what is run is what players got.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { say } from './windows-path-steps.mjs';

const RELEASES = 'https://github.com/mabelguide/mabelguide/releases';
/* 2.5.0 is the oldest that can update itself to today's: its product and keys are the same */
export const PUBLISHED = {
    '2.5.0': '103c88b62bed749042516157d3d570adb47fd11532a953d658c8cad34359549d',
    '2.6.0': '006d8c0e1ec6df91ad91c162db11ffb4e9cdeb75a07f33d1d06846d73d7f6aac',
};

export async function newestPublished() {
    const answer = await fetch(`${RELEASES}/latest`, { redirect: 'manual' });
    const version = /\/tag\/v(\d+\.\d+\.\d+)$/.exec(answer.headers.get('location') ?? '')?.[1];
    if (!version) throw new Error(`GitHub named no newest release (${answer.status})`);
    return version;
}

/** Downloads a published Setup into `folder`; where it is. */
export async function downloadSetup(version, folder) {
    const pinned = PUBLISHED[version];
    if (!pinned) throw new Error(`no published Setup of ${version} is pinned here`);
    const name = `Mabel-${version}-Setup.exe`;
    const answer = await fetch(`${RELEASES}/download/v${version}/${name}`);
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    const bytes = Buffer.from(await answer.arrayBuffer());
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== pinned) throw new Error(`${name}'s sha256 is ${sha256}`);
    const file = path.join(folder, name);
    fs.writeFileSync(file, bytes);
    say(`downloaded the published ${name}, ${bytes.length} bytes, its sha256 as pinned`);
    return file;
}
