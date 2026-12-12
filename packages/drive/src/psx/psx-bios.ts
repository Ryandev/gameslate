import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/*
 * The PlayStation BIOS a BizHawk replay boots (BizHawk's PS1 cores need one; RetroArch's
 * pcsx_rearmed attract runs use its built-in HLE BIOS instead). A BIOS is copyrighted: drive
 * never downloads one, and takes only a dump from the player's own console, named by `PSX_BIOS`
 * (the environment, or `.env.local`). It is known by its hash before anything runs: an unknown
 * file, a bad dump or another console's ROM is refused, never booted.
 */

export const PSX_BIOS_BYTES = 512 * 1024;

/** BizHawk's firmware region of a BIOS (`PSX+U`), as a movie's header names it (`PSX_Firmware_U`). */
export type PsxBiosRegion = 'U' | 'J' | 'E';

export interface KnownPsxBios {
    sha1: string;
    /** the consoles it shipped in and its version line, as BizHawk's firmware database names them */
    name: string;
    region: PsxBiosRegion;
}

/* Good 512 KB dumps, by SHA-1, from BizHawk's FirmwareDatabase.cs (2.9.1); the bad dumps it lists are left out, so they are refused. */
export const KNOWN_PSX_BIOSES: readonly KnownPsxBios[] = [
    {
        sha1: '649895efd79d14790eabb362e94eb0622093dfb9',
        name: 'DTL-H1001, v2.0 05/07/95 A',
        region: 'U',
    },
    {
        sha1: 'ca7af30b50d9756cbd764640126c454cff658479',
        name: 'DTL-H1101, v2.1 07/17/95 A',
        region: 'U',
    },
    {
        sha1: '10155d8d6e6e832d6ea66db9bc098321fb5e8ebf',
        name: 'SCPH-1001, v2.2 12/04/95 A',
        region: 'U',
    },
    {
        sha1: '0555c6fae8906f3f09baf5988f00e55f88e9f30b',
        name: 'SCPH-5501/5503/7003, v3.0 11/18/96 A',
        region: 'U',
    },
    {
        sha1: '14df4f6c1e367ce097c11deae21566b4fe5647a9',
        name: 'SCPH-7001/7501/7503/9001, v4.1 12/16/97 A',
        region: 'U',
    },
    {
        sha1: 'dcffe16bd90a723499ad46c641424981338d8378',
        name: 'SCPH-101 (PSone), v4.5 05/25/00 A',
        region: 'U',
    },
    { sha1: '343883a7b555646da8cee54aadd2795b6e7dd070', name: 'SCPH-1000, v1.0 J', region: 'J' },
    {
        sha1: 'b06f4a861f74270be819aa2a07db8d0563a7cc4e',
        name: 'SCPH-3000, v1.1 01/22/95 J',
        region: 'J',
    },
    {
        sha1: 'e38466a4ba8005fba7e9e3c7b9efeba7205bee3f',
        name: 'SCPH-3500, v2.1 07/17/95 J',
        region: 'J',
    },
    {
        sha1: 'ffa7f9a7fb19d773a0c3985a541c8e5623d2c30d',
        name: 'SCPH-5000, v2.2 12/04/95 J',
        region: 'J',
    },
    {
        sha1: 'b05def971d8ec59f346f2d9ac21fb742e3eb6917',
        name: 'SCPH-5500, v3.0 09/09/96 J',
        region: 'J',
    },
    {
        sha1: '77b10118d21ac7ffa9b35f9c4fd814da240eb3e9',
        name: 'SCPH-7000/7500/9000, v4.0 08/18/97 J',
        region: 'J',
    },
    {
        sha1: '339a48f4fcf63e10b5b867b8c93cfd40945faf6c',
        name: 'SCPH-100 (PSone), v4.3 03/11/00 J',
        region: 'J',
    },
    {
        sha1: '20b98f3d80f11cbf5a7bfd0779b0e63760ecc62c',
        name: 'SCPH-1002, v2.0 05/10/95 E',
        region: 'E',
    },
    {
        sha1: '76cf6b1b2a7c571a6ad07f2bac0db6cd8f71e2cc',
        name: 'SCPH-1002, v2.1 07/17/95 E',
        region: 'E',
    },
    {
        sha1: 'b6a11579caef3875504fcf3831b8e3922746df2c',
        name: 'SCPH-1002, v2.2 12/04/95 E',
        region: 'E',
    },
    {
        sha1: 'f6bc2d1f5eb6593de7d089c425ac681d6fffd3f0',
        name: 'SCPH-5502/5552, v3.0 01/06/97 E',
        region: 'E',
    },
    {
        sha1: '8d5de56a79954f29e9006929ba3fed9b6a418c1d',
        name: 'SCPH-7002/7502/9002, v4.1 12/16/97 E',
        region: 'E',
    },
    {
        sha1: 'beb0ac693c0dc26daf5665b3314db81480fa5c7c',
        name: 'SCPH-102 (PSone), v4.4 03/24/00 E',
        region: 'E',
    },
];

/** A BIOS read and known: its bytes and what the table says of it. */
export interface PsxBios extends KnownPsxBios {
    bytes: Buffer;
}

export const sha1Of = (bytes: Uint8Array) => crypto.createHash('sha1').update(bytes).digest('hex');

/** The BIOS these bytes are; throws, giving only the hash, when they aren't a known good dump. */
export function identifyPsxBios(
    bytes: Buffer,
    table: readonly KnownPsxBios[] = KNOWN_PSX_BIOSES,
): PsxBios {
    const sha1 = sha1Of(bytes);
    const known = table.find(b => b.sha1 === sha1);
    if (!known)
        throw new Error(
            `PSX_BIOS isn't a known PlayStation BIOS dump (${bytes.length} bytes, sha1 ${sha1}): ` +
                'dump the BIOS of your own console (512 KB); drive never downloads one',
        );
    if (bytes.length !== PSX_BIOS_BYTES)
        throw new Error(`a PlayStation BIOS is ${PSX_BIOS_BYTES} bytes, not ${bytes.length}`);
    return { ...known, bytes };
}

/*
 * The variable's value from the environment, else from `.env.local` in the directory drive runs
 * from (the repo, as every drive command is run). drive is bundled into dist/gameslate.mjs, which
 * can't reach tools/local-env.mjs; this reads the same file for the one variable it needs.
 */
export function findEnvValue(
    name: string,
    env: NodeJS.ProcessEnv = process.env,
    file = path.resolve('.env.local'),
): string | undefined {
    const value = env[name];
    if (value) return value;
    if (!fs.existsSync(file)) return undefined;
    return parseEnvFile(fs.readFileSync(file, 'utf8')).get(name);
}

/* `NAME=value` lines, `#` comments, optional quotes: what .env.local holds */
function parseEnvFile(text: string): Map<string, string> {
    const values = new Map<string, string>();
    for (const line of text.split(/\r?\n/)) {
        const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
        if (!m?.[1] || m[2] === undefined || m[2] === '') continue;
        values.set(m[1], m[2].replace(/^(['"])(.*)\1$/, '$2'));
    }
    return values;
}

/** The BIOS `PSX_BIOS` names, read and known; throws when it's unset, unreadable or unknown. */
export function psxBiosFromEnv(
    env: NodeJS.ProcessEnv = process.env,
    file = path.resolve('.env.local'),
): PsxBios {
    const biosPath = findEnvValue('PSX_BIOS', env, file);
    if (biosPath === undefined)
        throw new Error(
            'PSX_BIOS is not set (the BIOS dumped from your own PlayStation, for BizHawk). ' +
                'Set it in the environment or in .env.local (copy .env.local.example)',
        );
    let bytes: Buffer;
    try {
        bytes = fs.readFileSync(biosPath);
    } catch (e) {
        /* the error names the file; a BIOS is named by its hash only, never its path */
        const code = e instanceof Error && 'code' in e ? String(e.code) : 'unreadable';
        throw new Error(`PSX_BIOS names a file that can't be read (${code})`);
    }
    return identifyPsxBios(bytes);
}

/**
 * Puts the BIOS in `<bizhawk>/Firmware/` under a name of its hash (never the player's file
 * name), unless the same bytes are there already; the file's path.
 */
export function installPsxBios(bizhawkDir: string, bios: PsxBios): string {
    const dir = path.join(bizhawkDir, 'Firmware');
    const file = path.join(dir, `gameslate-psx-${bios.sha1}.bin`);
    if (fs.existsSync(file) && sha1Of(fs.readFileSync(file)) === bios.sha1) return file;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, bios.bytes);
    return file;
}

/**
 * The config.ini entry that makes BizHawk boot this BIOS for the region (`PSX+U`): a user's
 * choice, which BizHawk honours even for a BIOS its database calls unacceptable for the region
 * (SCPH-1001's v2.2 is, beside v3.0; FirmwareManager.cs, 2.9.1).
 */
export function biosConfig(
    region: PsxBiosRegion,
    windowsFile: string,
): { FirmwareUserSpecifications: Record<string, string> } {
    return { FirmwareUserSpecifications: { [`PSX+${region}`]: windowsFile } };
}

/*
 * The region of a serial's prefix, from the discs catalogued under it (2026-12-12): retail from
 * psxdatacenter.com's US, PAL and Japanese lists, promos and demos (PUPX, PAPX, PCPX, PEPX,
 * SLED, SCED, SCZS) from redump.org's PSX entries.
 */
const SERIAL_REGIONS: Readonly<Record<string, PsxBiosRegion>> = {
    SLUS: 'U',
    SCUS: 'U',
    PUPX: 'U',
    SLES: 'E',
    SCES: 'E',
    SLED: 'E',
    SCED: 'E',
    PEPX: 'E',
    SLPS: 'J',
    SLPM: 'J',
    SCPS: 'J',
    SIPS: 'J',
    ESPM: 'J',
    PAPX: 'J',
    PCPX: 'J',
    SCZS: 'J',
};

/** The region a serial's disc boots: what BizHawk asks its firmware for (`PSX+U`). */
export function serialRegion(buildId: string): PsxBiosRegion {
    const prefix = buildId.slice(0, 4).toUpperCase();
    const region = SERIAL_REGIONS[prefix];
    if (region === undefined) throw new Error(`${buildId}: no region known for a ${prefix} serial`);
    return region;
}

/** What the BIOS check concludes: the BIOS to boot is the movie's, or another one allowed. */
export function checkPsxBios(
    movie: { bios?: { region: PsxBiosRegion; sha1: string } },
    bios: PsxBios,
    region: PsxBiosRegion,
    otherBios: string | undefined,
): 'movie' | 'other' {
    if (otherBios !== undefined && otherBios !== 'allow')
        throw new Error(`--other-bios takes "allow", not "${otherBios}"`);
    if (bios.region !== region)
        throw new Error(
            `the disc boots a ${region} BIOS; PSX_BIOS is ${bios.name} (${bios.region})`,
        );
    if (movie.bios && movie.bios.region !== region)
        throw new Error(`the movie booted a ${movie.bios.region} BIOS, the disc is ${region}`);
    if (movie.bios?.sha1 === bios.sha1) return 'movie';
    if (otherBios === 'allow') return 'other';
    throw new Error(
        movie.bios
            ? `the movie was made on the BIOS with sha1 ${movie.bios.sha1}; PSX_BIOS is ${bios.name} (${bios.sha1}). ` +
                  'A BIOS boots in its own time, so the movie may desync: --other-bios allow plays it anyway (then prove it holds sync)'
            : `the movie's header names no BIOS; --other-bios allow plays it on ${bios.name} (then prove it holds sync)`,
    );
}
