import { DEVICE_COOKIE, DEVICE_LIFETIME_MS } from './store.js';

/* A paired device's cookie, as a header reads and writes it (docs/specs/pairing.md, PAIRING-26). */

/* the cookie lasts as long as the PC keeps the device, the browsers' 400-day cap (PAIRING-15) */
const COOKIE_MAX_AGE_S = DEVICE_LIFETIME_MS / 1000;

/** The device cookie's value in a Cookie header, or undefined. */
export function deviceCookieOf(header: string | undefined): string | undefined {
    if (header === undefined) return undefined;
    for (const part of header.split(';')) {
        const at = part.indexOf('=');
        if (at < 0) continue;
        if (part.slice(0, at).trim() === DEVICE_COOKIE) return part.slice(at + 1).trim();
    }
    return undefined;
}

/** The Set-Cookie that pairs this device (PAIRING-26). */
export function deviceCookie(secret: string): string {
    return `${DEVICE_COOKIE}=${secret}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE_S}`;
}
