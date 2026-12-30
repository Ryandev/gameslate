/** What changes the disk. */
export interface Disk {
    mkdir(dir: string): void;
    rename(from: string, to: string): void;
    link(to: string, at: string): void;
    unlink(at: string): void;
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
