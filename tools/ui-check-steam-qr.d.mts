interface Box {
    left: number;
    top: number;
    right: number;
    bottom: number;
}
export function qrSheetProblems(
    size: { name: string; width: number; height: number; minQr: number },
    m: {
        view: { width: number; height: number };
        backdrop: Box;
        sheet: Box & { scrollHeight: number; clientHeight: number };
        qr: { width: number; height: number };
        parts: (Box & { name: string })[];
        closeFocused: boolean;
    },
): string[];
export function checkSteamQr(
    engines: Record<string, unknown>,
    at: {
        game: string;
        port: number;
        expect: (label: string, ok: boolean, message: string) => void;
    },
): Promise<void>;
