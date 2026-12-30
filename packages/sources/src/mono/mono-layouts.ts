import type { MonoObjects } from '@mabelguide/sdk';

/*
 * Where each Mono library keeps things, one entry per exact library (docs/specs/unity-mono.md,
 * "Adding a Mono library"). A library that isn't here is refused: no nearby entry is tried.
 * `mono-library.test.ts` checks an entry against the library itself.
 */

/** Unity's Mono libraries, the old one and the one since Unity 2018: on Linux, then in a Windows
 * game under Proton. One no layout is for is refused, not waited for. */
export const MONO_LIBRARIES: readonly string[] = [
    'libmono.so',
    'libmonobdwgc-2.0.so',
    'mono.dll',
    'mono-2.0-bdwgc.dll',
];
/** Whose build id names a library that has none of its own. */
export const UNITY_PLAYER = 'UnityPlayer.so';
/** The file that holds the engine, where the program doesn't: on Linux, then under Proton. */
export const UNITY_PLAYERS: readonly string[] = [UNITY_PLAYER, 'UnityPlayer.dll'];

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
        /** The newer Mono keeps a generic instance's (`List<Pin>`) field count only in the class it was
         * made from (`List<T>`): how to tell one, and the way there. */
        readonly genericInstance: null | {
            readonly kindAt: number;
            readonly kind: number;
            /** the instance's description, then the class within it */
            readonly madeFrom: number;
            readonly definition: number;
        };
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

/** What Mono's source fixes. The rest only a built library shows: which it is, and its list. */
export type MonoStructs = Omit<MonoLayout, 'unity' | 'library' | 'identity' | 'assemblyList'>;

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
        genericInstance: null,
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

/*
 * Unity 6000.0's `libmonobdwgc-2.0.so` on Linux x86-64. COMPUTED FROM SOURCE, NOT YET SEEN ON A
 * RUNNING GAME: `offsetof` in Unity's own Mono source at tag 6000.0.50f1 (MIT), the same at 6000.0.0f1,
 * 6000.0.61f1 and 6000.0.87f1 (2026-12-24, `mono-source.test.ts`). The `asr` crate (Apache-2.0 or MIT)
 * measured the same on Linux for 2021.2.0f1.
 *
 * Not in `MONO_LAYOUTS`, so every Unity 6 game for Linux is still refused. A layout also needs the build id of
 * the game's own `UnityPlayer.so` and where its library keeps the assembly list, which no source gives:
 * docs/specs/unity-mono.md, "Adding a Mono library".
 */
export const UNITY_6000_0_STRUCTS: MonoStructs = {
    assembly: { name: 0x10, image: 0x60 },
    classTable: { size: 0x4d0 + 0x18, rows: 0x4d0 + 0x20 },
    cls: {
        bytes: 0x108,
        finished: { at: 0x20, bit: 0x01 },
        image: 0x38,
        parent: 0x28,
        nestedIn: 0x30,
        name: 0x40,
        namespace: 0x48,
        fieldCount: 0xf8,
        genericInstance: { kindAt: 0x1b, kind: 3, madeFrom: 0xe8, definition: 0x00 },
        fields: 0x90,
        runtimeInfo: 0xc8,
        nextInRow: 0x100,
    },
    field: { bytes: 0x20, type: 0x00, name: 0x08, offset: 0x18 },
    typeAttributes: 0x08,
    runtimeInfo: { lastDomain: 0x00, tables: 0x08 },
    statics: { kind: 'after-methods', methods: 0x48, methodCount: 0x54 },
    objectHeader: 0x10,
    objects: { stringLength: 0x10, stringChars: 0x14, arrayLength: 0x18, arrayItems: 0x20 },
};

/*
 * Unity 6000.0.61f1's `mono-2.0-bdwgc.dll`, the Mono of a Windows game under Proton, named by the GUID
 * of its own PDB. The structs are the ones above but for a class's fields from `parent` on, 8 bytes
 * later: Microsoft's compiler packs the bit fields before them another way. Read off the library's own
 * accessors on 2026-12-28: the assembly list (`mono_assembly_foreach`), an assembly's image, and in
 * `cls` the image, parent, nestedIn, name, namespace, field count and generic instance, the fields, a
 * string's parts and an array's items. The rest was found in the running game. The whole of it then
 * agreed with that library in a program of ours (`mono-library.test.ts`, 2026-12-29).
 */
const UNITY_6000_0_WINDOWS: MonoLayout = {
    ...UNITY_6000_0_STRUCTS,
    unity: '6000.0.61f1',
    library: 'mono-2.0-bdwgc.dll',
    identity: { file: 'mono-2.0-bdwgc.dll', buildId: '0b47e2fa04d39e4baf66252c55dae054' },
    assemblyList: 0x740f90,
    cls: {
        bytes: 0x110,
        finished: { at: 0x20, bit: 0x01 },
        image: 0x40,
        parent: 0x30,
        nestedIn: 0x38,
        name: 0x48,
        namespace: 0x50,
        fieldCount: 0x100,
        genericInstance: { kindAt: 0x1b, kind: 3, madeFrom: 0xf0, definition: 0x00 },
        fields: 0x98,
        runtimeInfo: 0xd0,
        nextInRow: 0x108,
    },
    statics: { kind: 'after-methods', methods: 0x48, methodCount: 0x5c },
};

/*
 * Unity 2017.4.40f1's `mono.dll`, from Blasphemous for Windows, named by the GUID of its own PDB. The
 * structs are Linux's but for a class's fields from `parent` on, 8 bytes later, as in Unity 6's. Read
 * off the library's own code on 2026-12-29: the assembly list (`mono_assembly_foreach`), an assembly's
 * image, in `cls` the flag (`mono_class_init`), image, parent, nestedIn, name, namespace, field count
 * and fields (`mono_class_get_fields`, a field's size too), the runtime info and its domains
 * (`mono_class_vtable`), the class table and the next class (`mono_image_init`, which sets them up),
 * `field`, the attributes, the statics, a string's parts (`mono_string_to_utf8`) and an array's items.
 * An assembly's name and an array's length are Linux's. The whole of it then agreed with that library
 * in a program of ours (`mono-library.test.ts`).
 */
const UNITY_2017_4_WINDOWS: MonoLayout = {
    ...UNITY_2017_4,
    library: 'mono.dll',
    identity: { file: 'mono.dll', buildId: '9c5ec3c172fdbf4eaf5ee7c932e2865d' },
    assemblyList: 0x267310,
    cls: {
        bytes: 0x110,
        finished: { at: 0x20, bit: 0x01 },
        image: 0x48,
        parent: 0x30,
        nestedIn: 0x38,
        name: 0x50,
        namespace: 0x58,
        fieldCount: 0x9c,
        genericInstance: null,
        fields: 0xb0,
        runtimeInfo: 0x100,
        nextInRow: 0x108,
    },
};

export const MONO_LAYOUTS: readonly MonoLayout[] = [
    UNITY_2017_4,
    UNITY_6000_0_WINDOWS,
    UNITY_2017_4_WINDOWS,
];
