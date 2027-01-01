import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { monotonicMs } from '@mabelguide/sources';
import { rpcs3ConfigDir, rpcs3Hdd0 } from '@mabelguide/sources/consoles/ps3';
import { findHeadlessEmulator, findProcessInfo } from './headless-emulator.js';
import {
    parseHeadlessRecipe,
    runHeadlessRecipe,
    type RecipeActions,
} from './common/headless-recipe.js';
import {
    ensureRetroarchProfile,
    findRetroarch,
    startedThroughProfile,
} from './common/headless-retroarch.js';
import { PC_ROOT } from './common/pc-host.js';
import { importVms } from './dreamcast/headless-vmu.js';
import { importGci } from './gamecube/headless-card.js';
import { PSX_PRESS_MAPS } from './psx/psx-headless-pad.js';
import { SNES_PRESS_MAPS } from './snes/snes-headless-pad.js';
import { padInput, pressPad } from './common/retroarch-pad.js';
import { followPhases } from './common/reader-log.js';
import { parseStepsFile, parseStepsFlag } from './common/steps.js';
import { X11Keyboard } from './common/x11-input.js';
import { ensureRpcs3Profile, importRpcs3Save } from './ps3/rpcs3-profile.js';
import { ensureXeniaProfile, importXeniaSave } from './xbox360/xenia-profile.js';
import { guard } from '@mabelguide/sdk';

/*
 * `mabel drive headless …`: what gs-game (deploy/gs-game) asks of Mabel for a game it
 * runs headless on the gaming PC: the emulators' own profiles, which emulator a game is in, and
 * presses and boot recipes in it (docs/emulator-driving.md, "Headless runs on the gaming PC").
 */

const profileRoot = (name: string) => path.join(os.homedir(), PC_ROOT, name);
const RPCS3_ROOT = 'rpcs3-headless';
const RETROARCH_ROOT = 'retroarch-headless';
const XENIA_ROOT = 'xenia-headless';

/* the player's RPCS3 folders, as RPCS3 finds them for the player's own launches */
function playerRpcs3() {
    const config = rpcs3ConfigDir(process.env);
    const vfs = path.join(config, 'vfs.yml');
    const cacheBase = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
    return {
        config,
        cache: path.join(cacheBase, 'rpcs3'),
        hdd0: rpcs3Hdd0(config, fs.existsSync(vfs) ? fs.readFileSync(vfs, 'utf8') : null),
    };
}

function profile(which: string | undefined, playerDir: string | undefined): number {
    if (which === 'rpcs3') {
        const p = ensureRpcs3Profile(profileRoot(RPCS3_ROOT), playerRpcs3());
        process.stdout.write(`XDG_CONFIG_HOME=${p.configHome}\nXDG_CACHE_HOME=${p.cacheHome}\n`);
        return 0;
    }
    if (which === 'retroarch') {
        const root = profileRoot(RETROARCH_ROOT);
        const playerConfig = path.join(
            process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
            'retroarch',
        );
        const real = findRetroarch(process.env.PATH ?? '', path.join(root, 'bin'));
        /* nothing on a PC with no RetroArch: gs-game then puts nothing on PATH */
        if (real !== undefined)
            process.stdout.write(`${ensureRetroarchProfile(root, playerConfig, real)}\n`);
        return 0;
    }
    if (which === 'xenia' && playerDir) {
        /* the player's portable Xenia, as xbox360-mabel finds it from EmuDeck's settings */
        process.stdout.write(
            `${ensureXeniaProfile(profileRoot(XENIA_ROOT), { dir: path.resolve(playerDir) })}\n`,
        );
        return 0;
    }
    throw new Error(
        "usage: mabel drive headless profile rpcs3|retroarch|xenia <the player's Xenia folder>",
    );
}

/* presses a `drive press` key: RetroArch's network pad, or an X key into $DISPLAY's focus (a
 * headless gamescope's display holds only the game, and gamescope gives it the keyboard) */
async function pressKey(key: string, holdMs: number): Promise<void> {
    const pad = padInput(key);
    if (pad !== null) return pressPad(pad, holdMs);
    const keyboard = await X11Keyboard.open();
    try {
        await keyboard.press(key, holdMs);
    } finally {
        keyboard.close();
    }
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function actions(shot: RecipeActions['shot']): RecipeActions {
    return {
        press: pressKey,
        shot,
        sleep,
        now: monotonicMs,
        log: line => process.stdout.write(`${line}\n`),
    };
}

/** The consoles' own button maps, beside the emulators' in headless-buttons.ts. */
const CONSOLE_PRESS_MAPS = { ...PSX_PRESS_MAPS, ...SNES_PRESS_MAPS };

/** `headless press <emulator> "Cross, wait 2s, Circle 0.5s"`: steps without shots. */
async function press(emulator: string | undefined, steps: string | undefined): Promise<number> {
    guard(emulator && steps, 'usage: mabel drive headless press <emulator> <steps>');
    const parsed = parseHeadlessRecipe(parseStepsFlag(steps), emulator, CONSOLE_PRESS_MAPS);
    guard(!parsed.some(s => s.kind === 'shot'), 'press takes no shot: use a recipe');
    guard(!parsed.some(s => s.kind === 'until'), 'press has no reader to wait on: use a recipe');
    await runHeadlessRecipe(
        parsed,
        '',
        actions(() => Promise.resolve()),
    );
    return 0;
}

/** `headless recipe <emulator> <file> <out dir> <gs-game> <name> [<reader's log>]`: shots through
 * gs-game shot; the log is what a `wait until <phase>` step waits on. */
async function recipe(args: readonly string[]): Promise<number> {
    const [emulator, file, outDir, gsGame, name, readerLog] = args;
    guard(
        emulator && file && outDir && gsGame && name,
        'usage: mabel drive headless recipe <emulator> <file> <out dir> <gs-game> <name> [<reader log>]',
    );
    const steps = parseHeadlessRecipe(
        parseStepsFile(fs.readFileSync(file, 'utf8'), file),
        emulator,
        CONSOLE_PRESS_MAPS,
    );
    fs.mkdirSync(outDir, { recursive: true });
    fs.copyFileSync(file, path.join(outDir, 'recipe.steps'));
    const shot = (out: string) => {
        execFileSync(gsGame, ['shot', name, out], { stdio: ['ignore', 'ignore', 'inherit'] });
        return Promise.resolve();
    };
    await runHeadlessRecipe(steps, outDir, {
        ...actions(shot),
        ...(readerLog ? { phases: () => followPhases(readerLog) } : {}),
    });
    return 0;
}

/** `headless emulator <pid>…`: the emulator among those processes, "none" without one. */
function emulator(rest: readonly string[]): number {
    const pids = rest.map(Number);
    guard(
        pids.length !== 0 && pids.every(Number.isInteger),
        'usage: mabel drive headless emulator <pid>…',
    );
    const processes = pids.flatMap(pid => findProcessInfo(pid) ?? []);
    const found = findHeadlessEmulator(processes);
    const args = processes.find(p => p.pid === found?.pid)?.args ?? [];
    guard(
        !found?.emulator.startsWith('retroarch:') ||
            startedThroughProfile(args, profileRoot(RETROARCH_ROOT)),
        "RetroArch didn't start through the headless profile (no network pad; the player's saves): stop it",
    );
    /* none: a game with no emulator gs-game knows, which shot grabs through X instead */
    process.stdout.write(found ? `${found.emulator} ${found.pid}\n` : 'none\n');
    return 0;
}

/** The headless profile a save goes into, by the emulator that keeps it: a GameCube `.gci`
 * onto RetroArch's memory card, a Dreamcast `.VMS` (beside its `.VMI`) onto RetroArch's VMU, an Xbox 360 title's folder (named by its title id) into Xenia's
 * content, anything else into RPCS3's dev_hdd0 as a PS3 save folder. gs-game refuses an import
 * while that emulator runs headless (it writes its own copy back), and only then. */
export function saveTargetOf(src: string): 'retroarch' | 'xenia' | 'rpcs3' {
    if (/\.(?:gci|vms)$/i.test(src)) return 'retroarch';
    if (/^[0-9A-F]{8}$/i.test(path.basename(path.resolve(src)))) return 'xenia';
    return 'rpcs3';
}

function saveSource(src: string | undefined): string {
    guard(
        src,
        'usage: mabel drive headless save-import|save-target <PS3 save folder | GameCube .gci | Dreamcast .VMS | Xbox 360 title folder>',
    );
    return src;
}

function saveImport(src: string): number {
    const target = saveTargetOf(src);
    if (target === 'retroarch') {
        const { file, card, replaced } = /\.vms$/i.test(src)
            ? importVms(profileRoot(RETROARCH_ROOT), src)
            : importGci(profileRoot(RETROARCH_ROOT), src);
        process.stdout.write(
            `${replaced ? 'replaced' : 'added'} ${file} on the headless RetroArch profile's ${card}\n`,
        );
    } else if (target === 'xenia') {
        const { dest, replaced } = importXeniaSave(profileRoot(XENIA_ROOT), src);
        process.stdout.write(
            `${replaced ? 'replaced' : 'added'} ${path.basename(dest)}'s saves in the headless Xenia profile\n`,
        );
    } else {
        const { dest, replaced } = importRpcs3Save(profileRoot(RPCS3_ROOT), src);
        process.stdout.write(
            `${replaced ? 'replaced' : 'added'} ${path.basename(dest)} in the headless RPCS3 profile\n`,
        );
    }
    return 0;
}

/** Runs `drive headless <sub> …`; the exit code. */
export async function headless(args: readonly string[]): Promise<number> {
    const [sub, ...rest] = args;
    switch (sub) {
        case 'profile':
            return profile(rest[0], rest[1]);
        case 'emulator':
            return emulator(rest);
        case 'press':
            return press(rest[0], rest.slice(1).join(' '));
        case 'recipe':
            return recipe(rest);
        case 'save-target':
            process.stdout.write(`${saveTargetOf(saveSource(rest[0]))}\n`);
            return 0;
        case 'save-import':
            return saveImport(saveSource(rest[0]));
        case undefined:
        default:
            throw new Error(
                'usage: mabel drive headless profile|emulator|press|recipe|save-target|save-import …',
            );
    }
}
