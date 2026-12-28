/** The core's own "wasn't tested with core" notes are for the daemon's log, not for the terminal of
 * a game started with `gameslate run` (#867): a player reads that output as the game's. */
const UNTESTED = / wasn't tested with core /;

/** Where plugin loading's lines go for this command: `log` for all, but `run` drops that note. */
export const pluginLogFor =
    (command: string, log: (line: string) => void) =>
    (line: string): void => {
        if (command === 'run' && UNTESTED.test(line)) return;
        log(line);
    };
