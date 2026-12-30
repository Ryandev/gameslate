import type { DemoRoute } from './demoData.js';
import { guard } from '@mabelguide/sdk';

/*
 * `fetch` is not the only way the app reads the PC's files: pictures load through `<img src>`,
 * which no `fetch` stand-in sees. An image whose address is one of the snapshot's paths gets a
 * `blob:` address of its own bytes (same origin, nothing sent); any other address is left alone.
 */

const IMAGE_PATH = /^\/(local-assets|registry)\//;

export function installDemoImages(
    routes: Readonly<Record<string, DemoRoute>>,
    origin: string,
    /** an image of the PC's paths the snapshot lacks: it stays a broken picture, and is said */
    onUnanswered: (path: string) => void,
    proto: HTMLImageElement = HTMLImageElement.prototype,
): void {
    const urls = new Map<string, string>();
    const resolve = (value: string): string => {
        const url = new URL(value, origin);
        if (url.origin !== origin || !IMAGE_PATH.test(url.pathname)) return value;
        const route = routes[url.pathname];
        if (!route) {
            onUnanswered(url.pathname);
            return value;
        }
        let blob = urls.get(url.pathname);
        if (!blob) {
            blob = URL.createObjectURL(new Blob([route.body], { type: route.contentType }));
            urls.set(url.pathname, blob);
        }
        return blob;
    };
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'src');
    const getSrc: unknown = Reflect.get(descriptor ?? {}, 'get');
    const setSrc: unknown = Reflect.get(descriptor ?? {}, 'set');
    const setAttribute: unknown = Reflect.get(proto, 'setAttribute');
    guard(
        typeof getSrc === 'function' &&
            typeof setSrc === 'function' &&
            typeof setAttribute === 'function',
        'this browser has no img.src to adapt for the demo',
    );
    Object.defineProperty(proto, 'src', {
        configurable: true,
        enumerable: true,
        get(this: HTMLImageElement): string {
            return String(Reflect.apply(getSrc, this, []));
        },
        set(this: HTMLImageElement, value: string) {
            Reflect.apply(setSrc, this, [resolve(value)]);
        },
    });
    proto.setAttribute = function (this: HTMLImageElement, name: string, value: string) {
        Reflect.apply(setAttribute, this, [
            name,
            name.toLowerCase() === 'src' ? resolve(value) : value,
        ]);
    };
}
