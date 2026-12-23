import type { MonoObjects } from '@gameslate/sdk';

/*
 * Where each Mono library keeps things, one entry per exact library (docs/specs/unity-mono.md,
 * "Adding a Mono library"). A library that isn't here is refused: no nearby entry is tried.
 * `mono-library.test.ts` checks an entry against the library itself.
 */

/** Unity's Mono libraries, the old one and the one since Unity 2018: on Linux, then in a Windows
 * game under Proton, which no layout is for, so it is refused and not waited for. */
export const MONO_LIBRARIES: readonly string[] = [
    'libmono.so',
    'libmonobdwgc-2.0.so',
    'mono.dll',
    'mono-2.0-bdwgc.dll',
];
/** Whose build id names a library that has none of its own. */
export const UNITY_PLAYER = 'UnityPlayer.so';

/** A class's statics: a pointer in its method table, at one place or after the methods. */
type Statics =
    | { readonly kind: 'slot'; readonly at: number }
    | {
          readonly kind: 'after-methods';
          /** where the methods start in the method table */
          readonly methods: number;
          /** where a class keeps how many methods it has */
          readonly methodCount: number;
      };

export interface MonoLayout {
    /** the Unity version it was measured on */
    readonly unity: string;
    readonly library: string;
    /** the file whose build id names this library: itself, or `UnityPlayer.so` */
    readonly identity: { readonly file: string; readonly buildId: string };
    /** the list of loaded assemblies: a pointer, this far into the loaded library */
    readonly assemblyList: number;
    readonly assembly: { readonly name: number; readonly image: number };
    /** the table of an assembly's classes, within its image */
    readonly classTable: { readonly size: number; readonly rows: number };
    readonly cls: {
        /** how much of a class is read at once: past the last thing below */
        readonly bytes: number;
        /** the byte and bit Mono sets once the class is finished */
        readonly finished: { readonly at: number; readonly bit: number };
        readonly image: number;
        readonly parent: number;
        readonly nestedIn: number;
        readonly name: number;
        readonly namespace: number;
        readonly fieldCount: number;
        readonly fields: number;
        readonly runtimeInfo: number;
        readonly nextInRow: number;
    };
    readonly field: {
        readonly bytes: number;
        readonly type: number;
        readonly name: number;
        readonly offset: number;
    };
    /** a type's attributes (static, constant), within the type */
    readonly typeAttributes: number;
    /** a class's method tables, one per domain, within its runtime info */
    readonly runtimeInfo: { readonly lastDomain: number; readonly tables: number };
    readonly statics: Statics;
    /** where an object's own fields start */
    readonly objectHeader: number;
    readonly objects: MonoObjects;
}

/*
 * Unity 2017.4.40f1, from Blasphemous for Linux. Read off the library's own accessors on 2026-12-23:
 * the assembly list (`mono_assembly_foreach`), an assembly's image, everything in `cls` but the
 * runtime info and the next class, `field`, the attributes (`mono_field_get_flags`), the statics
 * (`mono_vtable_get_static_field_data`) and an array's items. The class table, the runtime info,
 * the next class, an assembly's name and a string's and an array's length were found on objects
 * of known values; the `asr` crate (Apache-2.0 or MIT) measured the
 * same for 2017.4.6f1.
 */
const UNITY_2017_4: MonoLayout = {
    unity: '2017.4.40f1',
    library: 'libmono.so',
    identity: { file: 'libmono.so', buildId: '93b5b95d7a6112b3f7d53b40e79a663cbcd62b14' },
    assemblyList: 0x4b4c68,
    assembly: { name: 0x10, image: 0x58 },
    classTable: { size: 0x3d0 + 0x18, rows: 0x3d0 + 0x20 },
    cls: {
        bytes: 0x108,
        finished: { at: 0x20, bit: 0x01 },
        image: 0x40,
        parent: 0x28,
        nestedIn: 0x30,
        name: 0x48,
        namespace: 0x50,
        fieldCount: 0x94,
        fields: 0xa8,
        runtimeInfo: 0xf8,
        nextInRow: 0x100,
    },
    field: { bytes: 0x20, type: 0x00, name: 0x08, offset: 0x18 },
    typeAttributes: 0x08,
    runtimeInfo: { lastDomain: 0x00, tables: 0x08 },
    statics: { kind: 'slot', at: 0x18 },
    objectHeader: 0x10,
    objects: { stringLength: 0x10, stringChars: 0x14, arrayLength: 0x18, arrayItems: 0x20 },
};

export const MONO_LAYOUTS: readonly MonoLayout[] = [UNITY_2017_4];
