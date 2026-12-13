import fs from 'node:fs';
import path from 'node:path';
import { insideFolder, readZip, topFolder } from '../packages/daemon/src/install/zip.ts';

/*
 * Unpacks a pinned preset release into `<outRoot>/<id>/` with the daemon's own zip reader, the one
 * URL installs use, not the system `unzip`: Info-ZIP restores symlink entries, and a link in a
 * plugin's folder would let the daemon serve any file on the PC (security audit L6). A symlink,
 * an absolute or `..` name, or a zip whose one folder isn't the plugin's id fails the build,
 * naming the entry.
 */

/** @param {Buffer} zip @param {{ id: string, version: string }} preset @param {string} outRoot */
export function unpackPreset(zip, preset, outRoot) {
    const label = `${preset.id} ${preset.version}`;
    const refused = reason => new Error(`${label}: the release zip is refused: ${reason}`);
    let files;
    let top;
    try {
        files = readZip(zip);
        top = topFolder(files);
    } catch (e) {
        throw refused(e instanceof Error ? e.message : String(e));
    }
    if (top !== preset.id) throw refused(`its folder is ${top}, not ${preset.id}`);
    const out = path.join(outRoot, preset.id);
    fs.rmSync(out, { recursive: true, force: true });
    for (const file of files) {
        const target = insideFolder(outRoot, file.name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, file.data, { mode: 0o644, flag: 'wx' });
    }
    return out;
}
