/** The modules of the QR code for `text` (byte mode, level M, up to version 10): true is dark, no quiet zone. */
export function qrMatrix(text: string): boolean[][];
/** An SVG of the code with its quiet zone; the same text always gives the same bytes. */
export function qrSvg(matrix: boolean[][], label: string): string;
