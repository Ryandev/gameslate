export const ICON_SVG: string;
export const ICON_ICO: string;
export const ICON_RECORD: string;
export const ICON_SIZES: number[];
export const TOUCH_ICON_PNG: string;
export const TOUCH_ICON_SIZE: number;
export function icoOf(images: { size: number; png: Buffer }[]): Buffer;
export function icoImages(
    ico: Buffer,
): { size: number; offset: number; bytes: number; isPng: boolean; width: number }[];
export function outerColour(svgText: string): string;
export function pngInfo(png: Buffer): { width: number; height: number; alpha: boolean };
export function sha256Of(bytes: Buffer): string;
export const ICON_SMALL_SVG: string;
export const APP_ICON_PNGS: readonly { size: number; file: string }[];
