import fs from 'node:fs';
import path from 'node:path';
import { ProfileWriter } from '../common/profile-writer.js';
import { cardFileFor, gciName, putGciOnCard } from './gci-card.js';
import { guard } from '@mabelguide/sdk';

/*
 * A shared `.gci` onto the headless RetroArch profile's own memory card (headless-retroarch.ts
 * copies the launcher's save folder into `saves/<name>/` on first use; the Dolphin core keeps its
 * cards in `User/GC/` there). Never the player's card: the only card written is under `root`.
 */

/** The headless profile's card for this save; throws when there's none (or several) yet. */
export function findHeadlessCard(root: string, cardFile: string): string {
    const saves = path.join(root, 'saves');
    const found = (fs.existsSync(saves) ? fs.readdirSync(saves) : [])
        .map(name => path.join('saves', name, 'User', 'GC', cardFile))
        .filter(rel => fs.statSync(path.join(root, rel), { throwIfNoEntry: false })?.isFile());
    guard(
        found.length === 1,
        found.length === 0
            ? `the headless RetroArch profile has no ${cardFile} yet: start the game with gs-game headless once (it makes the card), stop it, then import`
            : `the headless RetroArch profile has ${found.length} ${cardFile}s: ${found.join(', ')}`,
    );
    return found[0]!;
}

/** Puts `gciFile` on the card; returns the file's name, the card and whether it replaced one. */
export function importGci(
    root: string,
    gciFile: string,
): { file: string; card: string; replaced: boolean } {
    const gci = fs.readFileSync(gciFile);
    const rel = findHeadlessCard(root, cardFileFor(gci));
    const { card, replaced } = putGciOnCard(fs.readFileSync(path.join(root, rel)), gci);
    new ProfileWriter(root).write(rel, card);
    return { file: gciName(gci), card: rel, replaced };
}
