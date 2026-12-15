import fs from 'node:fs';
import path from 'node:path';
import { ProfileWriter } from '../common/profile-writer.js';
import { putVmsOnCard } from './vmu-card.js';

/*
 * A shared `.VMS` onto the headless RetroArch profile's own VMU (headless-retroarch.ts gives a
 * Flycast run the profile's own system folder, `system/<name>/`, with a copy of the launcher's
 * `dc/`, where Flycast keeps its VMUs). Never the player's VMU: the only card written is under
 * `root`.
 */

const VMU_A1 = path.join('dc', 'vmu_save_A1.bin');

/** The headless profile's VMU in port A1; throws when there's none (or several) yet. */
export function findHeadlessVmu(root: string): string {
    const system = path.join(root, 'system');
    const found = (fs.existsSync(system) ? fs.readdirSync(system) : [])
        .map(name => path.join('system', name, VMU_A1))
        .filter(rel => fs.statSync(path.join(root, rel), { throwIfNoEntry: false })?.isFile());
    if (found.length !== 1)
        throw new Error(
            found.length === 0
                ? 'the headless RetroArch profile has no VMU yet: start the Dreamcast game with gs-game headless once (it copies one), stop it, then import'
                : `the headless RetroArch profile has ${found.length} VMUs: ${found.join(', ')}`,
        );
    return found[0]!;
}

/** The `.VMI` beside a `.VMS`: the same name, its extension in either case; throws when absent. */
export function vmiBeside(vmsFile: string): string {
    const dir = path.dirname(vmsFile);
    const stem = path.basename(vmsFile).replace(/\.vms$/i, '');
    const found = fs.readdirSync(dir).filter(n => n.toLowerCase() === `${stem.toLowerCase()}.vmi`);
    if (found.length !== 1)
        throw new Error(
            `${found.length === 0 ? 'no' : 'more than one'} ${stem}.VMI beside ${vmsFile}: a .VMS imports with the .VMI that names it`,
        );
    return path.join(dir, found[0]!);
}

/** Puts `vmsFile` (with its `.VMI`) on the profile's VMU; returns the file's VMU name, the card
 * and whether it replaced one. */
export function importVms(
    root: string,
    vmsFile: string,
): { file: string; card: string; replaced: boolean } {
    const vmi = fs.readFileSync(vmiBeside(vmsFile));
    const rel = findHeadlessVmu(root);
    const { card, replaced, name } = putVmsOnCard(
        fs.readFileSync(path.join(root, rel)),
        vmi,
        fs.readFileSync(vmsFile),
    );
    new ProfileWriter(root).write(rel, card);
    return { file: name, card: rel, replaced };
}
