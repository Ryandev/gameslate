/** Why seen text on the gold page is under 4.5:1, or null; visually-hidden text is never missed. */
export function goldTextMissed(b: {
    text: string;
    color: string;
    y: number;
    top: string;
    bottom: string;
    hidden: boolean;
}): string | null;
