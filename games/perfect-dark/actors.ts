import type { EnemyActor, NpcActor } from '@gameslate/sdk';

/*
 * Live character classification for Perfect Dark (`g_ChrSlots[g_NumChrSlots]`, `chr.c` / `radar.c`).
 * Constants come from `src/include/constants.h` in `fgsfdsfgs/perfect_dark` (commit `514bf7a`).
 */

const ACT_DIE = 4;
const ACT_DEAD = 5;
const PROPTYPE_CHR = 3;
const CHRHFLAG_CLOAKED = 0x20000000;
const CHRH2FLAG_BLUESIGHT = 0x0008;
const CHRCFLAG_HIDDEN = 0x00000400;
const CHRCFLAG_UNPLAYABLE = 0x00800000;
const HEAD_JONATHAN = 0x28;
const TEAM_ALLY = 0x10;
const TEAM_NONCOMBAT = 0x80;
const MAX_ABS_XZ = 40000;
const MAX_ABS_Y = 20000;

export interface PdRawChr {
    chrnum: number;
    headnum?: number;
    actionType: number;
    bodynum: number;
    hidden: number;
    hidden2?: number;
    chrflags: number;
    team: number;
    propType: number;
    pos: { x: number; y: number; z: number };
    roomId?: number;
}

const NAMED_BODIES: Readonly<Record<number, string>> = {
    0x57: 'Elvis',
    0x58: 'Area 51 Guard',
    0x59: 'Technician',
    0x5a: 'Carrington',
    0x5b: 'Mr. Blonde',
    0x5c: 'Skedar Warrior',
    0x5d: 'Trent Easton',
    0x5e: 'dataDyne Shock Trooper',
    0x5f: 'Lab Technician',
    0x63: 'Office Worker',
    0x64: 'Office Worker',
    0x65: 'Secretary',
    0x66: 'Cassandra De Vries',
    0x67: 'Elvis',
    0x69: 'dataDyne Lab Tech',
    0x6a: 'dataDyne Security',
    0x6b: 'Dr. Caroll',
    0x6c: 'CamSpy',
    0x6e: 'dataDyne Guard',
    0x6f: 'dataDyne Trooper',
    0x71: 'Bio Technician',
    0x72: 'FBI Agent',
    0x73: 'CIA Agent',
    0x74: 'Area 51 Trooper',
    0x75: 'Area 51 Airman',
    0x76: 'Hoverbike Patrol',
    0x77: 'Flight Attendant',
    0x78: 'Flight Attendant',
    0x79: 'The President',
    0x7a: 'Flight Attendant',
    0x7b: 'Mini Skedar',
    0x7c: 'NSA Agent',
    0x7d: 'Presidential Security',
    0x7e: 'Negotiator',
    0x7f: 'G5 Guard',
    0x80: 'Pelagic Guard',
    0x81: 'G5 SWAT Guard',
    0x82: 'Air Base Guard',
    0x83: 'Maian Soldier',
    0x84: 'President Clone',
    0x85: 'President Clone',
    0x8b: 'Lab Technician',
    0x8c: 'dataDyne Sniper',
    0x8d: 'AF1 Pilot',
    0x8e: 'CI Technician',
    0x8f: 'CI Technician',
    0x90: 'Carrington',
    0x91: 'Jonathan',
    0x92: 'CI Soldier',
    0x93: 'Skedar Leader',
    0x94: 'Elvis',
};

const round1 = (v: number): number => Math.round(v * 10) / 10;

function validChrPos(p: { x: number; y: number; z: number }): boolean {
    return (
        Number.isFinite(p.x) &&
        Number.isFinite(p.y) &&
        Number.isFinite(p.z) &&
        Math.abs(p.x) < MAX_ABS_XZ &&
        Math.abs(p.y) < MAX_ABS_Y &&
        Math.abs(p.z) < MAX_ABS_XZ
    );
}

function isVisibleChr(c: PdRawChr): boolean {
    if (c.chrnum < 0 || c.propType !== PROPTYPE_CHR) return false;
    if (c.actionType === ACT_DIE || c.actionType === ACT_DEAD) return false;
    if ((c.chrflags & (CHRCFLAG_HIDDEN | CHRCFLAG_UNPLAYABLE)) !== 0) return false;
    if ((c.hidden & CHRHFLAG_CLOAKED) !== 0) return false;
    return validChrPos(c.pos);
}

/* `sightIsPropFriendly` (`sight.c:98-127`) & `chrCompareTeams` (`chraction.c:14835`):
 * `CHRH2FLAG_BLUESIGHT` marks friendly/innocent chrs placed on enemy teams (Villa Carrington,
 * Chicago CIA, AF1 attendants, Lab Techs), `HEAD_JONATHAN` marks disguised Jonathan in Area 51,
 * and `team` is an 8-bit bitmask (`TEAM_ALLY` | `TEAM_NONCOMBAT`). */
function isFriendlyChr(c: PdRawChr): boolean {
    if (((c.hidden2 ?? 0) & CHRH2FLAG_BLUESIGHT) !== 0) return true;
    if ((c.team & (TEAM_ALLY | TEAM_NONCOMBAT)) !== 0) return true;
    return c.headnum === HEAD_JONATHAN;
}

function chrLabel(c: PdRawChr, friendly: boolean): string {
    if (c.headnum === HEAD_JONATHAN) return 'Jonathan';
    const named = NAMED_BODIES[c.bodynum];
    if (named) return named;
    if ((c.team & TEAM_ALLY) !== 0) return 'Ally';
    return friendly ? 'Civilian' : 'Guard';
}

/** Splits active, visible `g_ChrSlots` entries into hostile `enemies` and friendly/neutral `npcs`. */
export function classifyPdChrs(chrs: readonly PdRawChr[]): {
    enemies: EnemyActor[];
    npcs: NpcActor[];
} {
    const enemies: EnemyActor[] = [];
    const npcs: NpcActor[] = [];
    for (const c of chrs) {
        if (!isVisibleChr(c)) continue;
        const friendly = isFriendlyChr(c);
        const base = {
            id: `chr_${c.chrnum}`,
            label: chrLabel(c, friendly),
            x: round1(c.pos.x),
            y: round1(c.pos.y),
            z: round1(c.pos.z),
            ...(c.roomId !== undefined && c.roomId >= 0 ? { roomId: c.roomId } : {}),
        };
        if (friendly) npcs.push(base);
        else enemies.push(base);
    }
    return { enemies, npcs };
}
