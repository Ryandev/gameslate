import { guard } from '../guard.js';
import type { MonoAnswer } from '../mono-schema.js';
import type { UnityNative } from '../unity-place-schema.js';
import { readDigits, readList, readMap, readOffset, readRecord, readText } from './wire-read.js';

/* `MonoAnswerSchema` (mono.ts) and `UnityNativeSchema` (unity-place.ts) without zod (TEMPLATE-31). */

function readSeen(value: unknown, at: string) {
    const seen = readRecord(value, at);
    const sprite = readRecord(seen.sprite, `${at}.sprite`);
    return {
        active: readOffset(seen.active, `${at}.active`),
        enabled: readOffset(seen.enabled, `${at}.enabled`),
        renderers: readList(seen.renderers, `${at}.renderers`, readOffset),
        sprite: {
            kind: readOffset(sprite.kind, `${at}.sprite.kind`),
            alpha: readOffset(sprite.alpha, `${at}.sprite.alpha`),
        },
    };
}

function readNativeOffsets(value: unknown, at: string) {
    const o = readRecord(value, at);
    const place = readRecord(o.place, `${at}.place`);
    const field = (name: string) => readOffset(o[name], `${at}.${name}`);
    return {
        cachedPointer: field('cachedPointer'),
        gameObject: field('gameObject'),
        components: field('components'),
        firstComponent: field('firstComponent'),
        tree: field('tree'),
        index: field('index'),
        places: field('places'),
        parents: field('parents'),
        transforms: field('transforms'),
        place: {
            bytes: readOffset(place.bytes, `${at}.place.bytes`),
            rotation: readOffset(place.rotation, `${at}.place.rotation`),
            scale: readOffset(place.scale, `${at}.place.scale`),
        },
        ...(o.seen === undefined ? {} : { seen: readSeen(o.seen, `${at}.seen`) }),
    };
}

function readNative(value: unknown, at: string): UnityNative {
    const native = readRecord(value, at);
    switch (native.kind) {
        case 'known':
            return { kind: 'known', offsets: readNativeOffsets(native.offsets, `${at}.offsets`) };
        case 'refused':
            return { kind: 'refused', reason: readText(native.reason, `${at}.reason`) };
        default:
            guard(false, () => `${at}.kind is neither known nor refused`);
    }
}

function readClass(value: unknown, at: string) {
    const cls = readRecord(value, at);
    return {
        fields: readMap(cls.fields, `${at}.fields`, readOffset),
        statics: readMap(cls.statics, `${at}.statics`, (address, where) =>
            BigInt(readDigits(address, where)),
        ),
    };
}

/** What the core's `findMono` answered, as JSON already parsed; refused when it isn't a `MonoAnswer`. */
export function readMonoAnswer(value: unknown): MonoAnswer {
    const answer = readRecord(value, 'the Mono answer');
    switch (answer.kind) {
        case 'found': {
            const objects = readRecord(answer.objects, 'objects');
            return {
                kind: 'found',
                classes: readMap(answer.classes, 'classes', readClass),
                objects: {
                    stringLength: readOffset(objects.stringLength, 'objects.stringLength'),
                    stringChars: readOffset(objects.stringChars, 'objects.stringChars'),
                    arrayLength: readOffset(objects.arrayLength, 'objects.arrayLength'),
                    arrayItems: readOffset(objects.arrayItems, 'objects.arrayItems'),
                },
                ...(answer.native === undefined
                    ? {}
                    : { native: readNative(answer.native, 'native') }),
            };
        }
        case 'waiting':
            return { kind: 'waiting', for: readList(answer.for, 'for', readText) };
        case 'refused':
            return { kind: 'refused', reason: readText(answer.reason, 'reason') };
        default:
            guard(false, () => "the Mono answer's kind is not found, waiting or refused");
    }
}
