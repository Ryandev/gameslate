/* What `mabel drive` takes, as `--help` prints it: one section per subcommand, each a header
 * line (`mabel drive <command> …`) and its indented continuation lines. */
const USAGE_LINES = [
    'usage: mabel drive freeze <pid> | thaw <pid>',
    '       mabel drive frame <pid> <out.png>       the screen, from RDRAM (frozen while read)',
    '       mabel drive peek <pid> <0xaddr:size> …  guest values (signed, console byte order)',
    "       mabel drive ram <pid> <out.bin>   the console's RAM, from the memory object the emulator keeps",
    "         open (Flycast's, Dolphin's), read through /proc/<pid>/fd with no ptrace (frozen while read); never over a file",
    "       mabel drive press [--pid <pid>] <key> [<holdMs>] …   keys (XTEST), into pid's window",
    "         a key pad:<BUTTON> (pad:START, pad:B) goes to RetroArch's network RetroPad instead",
    '       mabel drive tas <movie.bk2> <rom> <frame>[,<frame>…] --retroarch <exe> --core <.so>',
    '         [--options <core-options.cfg>] [--port <n>]   cores: parallel_n64, mupen64plus_next',
    '         [--opposite-c allow]  parallel_n64 only: send opposite C buttons held together as neither (refused otherwise)',
    '       mabel drive tas <movie.bk2> <rom> <frame>[,<frame>…] --emulator bizhawk',
    "         the movie's own emulator (Windows BizHawk from WSL, fetched into %LOCALAPPDATA%\\Mabel)",
    '         [--watch 0x80xxxxxx:<1|2|4>,…]  also snapshot whenever one changes, and at the end ("-" for no frames)',
    "         [--bizhawk <version>]  another BizHawk than the movie's (when its own can't run here)",
    '         [--resume <frame>]  carry on from the state a stopped run kept at that frame',
    '         [--collect <run id>]  file the snapshots of a run this command stopped watching (the id it printed)',
    '         [--video gliden64|angrylion]  replay a copy on that video plugin (a Jabo movie needs one: 2.x has no Jabo)',
    '         [--cpu interpreter|dynarec]  replay a copy on that core (the 1.x dynarec sits at frame 0 on Windows 11 24H2)',
    '         replay a BizHawk N64 movie in RetroArch to each frame; snapshot (state, save, RDRAM,',
    '         screen) in ~/.cache/mabel/snapshots/<rom sha1>/<movie>/<frame>/',
    '         [--poke <frame>:<u8|u16|u32|f32>@0x80xxxxxx=<value>[:hold],…] [--poke-file <file>]  write RAM at that',
    '         frame (once, or every frame until the next poke of it), snapshot just before and 30 and 120 frames on;',
    '         files apart from the unpoked snapshots, with pokes.json, and poked.json in each snapshot after a poke',
    '         [--press <frame>:<button>[:<frames held>],…] or [--steps "Start, wait 1s, A" | --steps-file <f>] --steps-at <frame>:',
    "         hold buttons on top of the movie's input from that frame (4 frames unless given), planned and followed blind;",
    '         snapshotted and filed as a poke is (pokes.json), played from a copy of the movie with them in its input',
    "         [--quiet <from>-<to>,…] the movie's own pad at rest over those input lines (a --steps-at recipe quiets its span)",
    '       mabel drive tas <movie.bk2> <disc.cue> <frame>[,<frame>…] --emulator bizhawk [--other-bios allow]',
    '         a PlayStation movie (psx/), on the BIOS dumped from your own console: PSX_BIOS (environment or',
    '         .env.local) names its file, a known dump checked by hash and never downloaded. Refused when the disc',
    "         isn't the movie's (BizHawk's disc hash) or the BIOS isn't the movie's (--other-bios allow plays it",
    '         anyway: prove it holds sync). Snapshots filed as a PS1 attract sample is (ram.bin, ram.json,',
    '         screen.png, sample.json) under ~/.cache/mabel/snapshots/<build id>/<movie>-bizhawk-<v>-bios-<sha1>/;',
    '         takes --watch 0x8xxxxxxx:<1|2|4>, --bizhawk, --resume, --collect, --poke (main RAM, little-endian),',
    '         --press/--steps on the pad (Up Down Left Right Select Start Triangle Cross Square Circle L1 L2 R1 R2), --quiet;',
    '         [--host pc] plays it on the gaming PC (MABEL_PC): Linux BizHawk under Mono, its series named bizhawk-<v>-mono',
    '       mabel drive attract <rom.z64> <frames> --every <n> | --watch 0x80xxxxxx:<1|2|4>,…',
    '         power on and send no input for that many frames, so the game plays its attract demos, in',
    '         BizHawk (2.9.1 unless --bizhawk); snapshot every n frames and on each watched change.',
    "         [--pak none|memory|rumble] player 1's pak; [--press <frame>:<button>,…] held 4 frames, past a",
    '         boot prompt; or a boot recipe followed blind: [--steps "wait 10s, Start, wait 1s, A"] or',
    '         [--steps-file <game>-load-save.steps]; [--save <.eep|.mpk|.sra|.fla|.SaveRAM>] start from that',
    '         save ([--save-order cart|swapped] for a .sra or .fla). Takes --resume, --collect, --video, --cpu and --poke as tas does',
    '         --retroarch <exe> --core <.so> [--options <cfg>] [--port <n>]: in RetroArch instead, as tas does, for a',
    "         game BizHawk can't boot; takes --every, --pak, --press and recipes, refuses BizHawk's flags and --save",
    '       mabel drive attract <disc.cue|.m3u> <frames> --every <n> | --watch 0x8xxxxxxx:<1|2|4>,…',
    '         --retroarch <exe> --core <pcsx_rearmed_libretro.so> [--port <n>]   a PlayStation disc (psx/):',
    "         played in RetroArch with no input on the core's HLE BIOS (no BIOS file); each sample pauses it,",
    '         reads the 2 MB RAM through /proc and has RetroArch shoot the screen; frames counted by the clock',
    "         at the core's rate; in ~/.cache/mabel/snapshots/<serial>.<exe crc32>/attract-retroarch-…/<frame>/",
    '       mabel drive m64 <movie.m64> <rom> --out <movie.bk2> [--bizhawk <version>] [--inexact allow]   a mupen64 movie as a .bk2 (one BizHawk pass)',
    '       mabel drive ra [--port <n>] <COMMAND …>     a RetroArch network command, and its answer',
    '       mabel drive sha1 <rom|disc.cue>   the build id and sha1 a plugin manifest pins the image by (kind "image"):',
    "         an N64 ROM's sha1 in big-endian (.z64) order whatever the dump's, a PS1 disc's data track",
    '       mabel drive disc-check <disc.cue|.iso|.gcm>   whether a copy of a PlayStation or GameCube disc is whole (first day of a game):',
    "         PlayStation: each sector's data against its own checksum, and the sha1 as it is, with the optional checksums empty,",
    '         with the standard repair codes and with both, to look up; GameCube: size, main.dol sha1, where each file starts. Exits 1 when it is not whole',
    '       mabel drive headless <profile|emulator|press|recipe|save-target|save-import> …   for gs-game on the gaming PC (deploy/gs-game):',
    "         profile rpcs3|retroarch   build a headless run's own emulator profile; emulator <pid>…   which emulator runs there;",
    '         press <emulator> "<steps>"   buttons now; recipe <emulator> <file> <out dir> <gs-game> <name>   a timed recipe',
    '         (wait 2s, Cross 0.5s, shot <label>); save-import <dir|.gci|.VMS>   a PS3 save into the headless RPCS3 profile, a GameCube .gci onto its RetroArch memory card, a Dreamcast .VMS (its .VMI beside it) onto its VMU;',
    '         save-target <dir|.gci|.VMS>   the emulator whose headless profile that save goes into (rpcs3, retroarch, xenia)',
    '       mabel drive find <snapshot dir> --values 10,19,30 | --changes changed,same',
    '         [--at <frame>,…] (default: every snapshot) [--limit <n>] [--decomp <dir|.elf>]',
    '         [--poked allow] (snapshots after a --poke are refused otherwise)',
    "         [--objdump <mips objdump>]  RAM addresses (1/2/4 bytes, in the console's byte order) whose values are",
    '         these at those snapshots ("?" for any), or that change in exactly those steps; ranked,',
    '         with the decomp functions that load or store each',
    '       mabel drive codes <snapshot dir> <cheats.txt|.cht|scripthawk.lua> [--at <frame>,…] [--rom <rom>] [--version <release>] [--flag-base <addr>]',
    '         each RAM value a GameShark / Action Replay list names (80/81, A0/A1, 88/89, D0-D3,',
    '         50 repeaters), read at those snapshots, with how often the series changes it; a',
    "         Project64 .cht needs --rom, and refuses one its header CRC doesn't name; [--poked allow] as find",
    '         over PlayStation snapshots, its GameShark types (30/80, 10/11/20/21, D0-D3, E0-E3, C0, 50)',
];

export const USAGE = USAGE_LINES.join('\n');

const HEADER_PREFIX = /^(usage: | {7})mabel drive /;
/* the commands a header names: `freeze <pid> | thaw <pid>` names two */
const HEADER_COMMANDS = /(?:^|\| )([a-z0-9-]+)\b/g;
const HELP_FLAGS: ReadonlySet<string> = new Set(['--help', '-h']);

/** The usage lines of one subcommand (all its sections, `tas` has two), as `usage: …`. */
export function usageFor(command: string): string | undefined {
    const picked: string[] = [];
    let inSection = false;
    for (const line of USAGE_LINES) {
        const header = HEADER_PREFIX.exec(line);
        if (header) {
            const names = [...line.slice(header[0].length).matchAll(HEADER_COMMANDS)];
            inSection = names.some(m => m[1] === command);
        }
        if (inSection) picked.push(picked.length ? line : line.replace(/^ {7}/, 'usage: '));
    }
    return picked.length ? picked.join('\n') : undefined;
}

/**
 * The text `--help` or `-h` asks for: the whole usage before a subcommand, that subcommand's
 * after one; undefined when the args don't ask (or name no known subcommand, which is a misuse).
 */
export function helpFor(args: readonly string[]): string | undefined {
    const [command, ...rest] = args;
    if (command === undefined) return undefined;
    if (HELP_FLAGS.has(command)) return USAGE;
    return rest.some(arg => HELP_FLAGS.has(arg)) ? usageFor(command) : undefined;
}
