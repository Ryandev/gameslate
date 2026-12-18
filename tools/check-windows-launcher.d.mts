export function makeRunFolder(tmp?: string): {
    root: string;
    folder: () => string;
    finish: (passed: boolean) => void;
};
