export function pairCodeProblems(
    size: string,
    m: {
        viewHeight: number;
        parts: {
            name: string;
            box: { top: number; bottom: number; width: number; height: number };
            shown: number;
        }[];
        doneFocused: boolean;
        ring: { style: string; width: number };
    },
): string[];
export function checkPairCode(
    engines: Record<string, unknown>,
    at: {
        game: string;
        port: number;
        expect: (label: string, ok: boolean, message: string) => void;
    },
): Promise<void>;
