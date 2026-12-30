/** What changes the disk. */
export interface Disk {
    mkdir(dir: string): void;
    rename(from: string, to: string): void;
    link(to: string, at: string): void;
    unlink(at: string): void;
    copy(from: string, to: string): void;
    write(file: string, text: string, mode: number): void;
}
export const DISK: Disk;
export const COMMANDS: string[];
export const FOLDERS: string[];
export const TEST_FOLDER: string;
export const START_SCRIPTS: string[];
export const ASIDE: string;
export function movePc(options: {
    home: string;
    systemctl: (args: string[]) => string;
    games: () => Promise<string[]>;
    say: (line: string) => void;
    disk?: Disk;
    go?: boolean;
    back?: boolean;
    dryRun?: boolean;
}): Promise<void>;
/** What is running, or throws when nothing can tell. */
export function runningGames(home: string): Promise<string[]>;
