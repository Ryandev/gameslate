import debug from 'debug';
import jsQR from 'jsqr';
import { guard } from '@gameslate/sdk';

const log = debug('gameslate:plugins');

/*
 * Reads a QR code out of a photo, on this device: the photo is drawn to an off-screen canvas,
 * decoded and dropped. It is never uploaded or stored (issue #33). The text is whatever the
 * QR's maker wrote, so the caller treats it as hostile.
 */

/** The longest side decoded: a phone photo is 4000+ px, and jsQR's time grows with the pixels. */
export const MAX_SIDE = 1600;

export interface Pixels {
    data: Uint8ClampedArray;
    width: number;
    height: number;
}

/** What reading a photo ends in: the QR's text, or why there is none. */
export type QrReading = { kind: 'text'; text: string } | { kind: 'none' } | { kind: 'unreadable' };

/** The QR's text in these pixels, or null when there is no QR. */
export function decodePixels(pixels: Pixels): string | null {
    const found = jsQR(pixels.data, pixels.width, pixels.height, {
        inversionAttempts: 'attemptBoth',
    });
    return found === null ? null : found.data;
}

/** The size a photo is decoded at: its longest side at most MAX_SIDE, each side at least 1. */
export function shrunkSize(width: number, height: number): { width: number; height: number } {
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}

/** The photo's pixels, shrunk to MAX_SIDE; rejects when the browser can't decode the file. */
export async function photoPixels(file: Blob): Promise<Pixels> {
    const bitmap = await createImageBitmap(file);
    try {
        const { width, height } = shrunkSize(bitmap.width, bitmap.height);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        guard(ctx !== null, 'no 2d canvas');
        ctx.drawImage(bitmap, 0, 0, width, height);
        const { data } = ctx.getImageData(0, 0, width, height);
        return { data, width, height };
    } finally {
        bitmap.close();
    }
}

/** Reads one photo. `pixels` is a parameter so tests need no canvas. */
export async function readQr(
    file: Blob,
    pixels: (file: Blob) => Promise<Pixels> = photoPixels,
): Promise<QrReading> {
    /* the decoder's own exceptions are never shown: both steps end in the same plain sentence */
    try {
        const text = decodePixels(await pixels(file));
        return text === null ? { kind: 'none' } : { kind: 'text', text };
    } catch (e) {
        /* Recovered: the player gets a plain sentence; the cause (no canvas, a bad buffer) is kept here */
        log('QR read failed: %O', e);
        return { kind: 'unreadable' };
    }
}

/** The longest text taken into the field (a manifest URL is at most 2000 characters). */
export const MAX_TEXT = 2000;

/** The web address in a QR's text, or null when the text isn't one (the field stays as it was); http passes, Look up refuses it as it does a typed one. */
export function planAddress(text: string): string | null {
    const trimmed = text.trim();
    /* a control character (a newline in a URL) is dropped by the field, so the two would differ */
    if ([...trimmed].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return null;
    try {
        const url = new URL(trimmed);
        return (url.protocol === 'https:' || url.protocol === 'http:') && trimmed.length <= MAX_TEXT
            ? trimmed
            : null;
    } catch {
        /* Recovered: text that doesn't parse as an address is not a link to take into the field, so null. */
        return null;
    }
}
