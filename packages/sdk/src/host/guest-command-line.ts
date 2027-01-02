import type { SandboxMemoryInfo } from '../index.js';
import type { GameMemory } from '../plugin/index.js';

/* a flag that carries its value (`--config=/home/user/x.cfg`): the flag kept, the value a path */
const FLAG_WITH_VALUE = /^(-[^=]*=)(.*)$/s;

/* an argument's last path segment: trailing separators dropped, then everything to the last one */
const lastSegment = (path: string): string => path.replace(/[\\/]+$/, '').replace(/^.*[\\/]/s, '');

/*
 * The guest sees only each argument's last path segment (a flag's `=` value likewise): idtech1,
 * the one plugin that reads the command line, wants the WAD names after `-iwad` and `-file`, and
 * a full path carries the player's home folder and user name (security audit M2). A plugin that
 * reads a native process's memory can still find argv on its stack: this keeps the path out of
 * what every plugin is handed, it isn't a wall.
 */
export const commandLineForGuest = (args: readonly string[]): string[] =>
    args.map(arg =>
        FLAG_WITH_VALUE.test(arg)
            ? arg.replace(
                  FLAG_WITH_VALUE,
                  (_arg, flag: string, value: string) => flag + lastSegment(value),
              )
            : lastSegment(arg),
    );

/** What a guest is told of the game's memory as its session starts. */
export const memoryInfoOf = (memory: GameMemory): SandboxMemoryInfo => ({
    buildId: memory.buildId,
    commandLine: commandLineForGuest(memory.commandLine),
    moduleBase: memory.moduleBase.toString(),
});
