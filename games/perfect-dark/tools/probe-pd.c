/*
 * Compiler-verified 64-bit struct offset probe for Perfect Dark PC port (`fgsfdsfgs/perfect_dark`,
 * commit `514bf7a`). Reproduces every offset already in `games/perfect-dark/offsets.ts`, then
 * prints `struct chrdata` and `struct prop` layout for live map actors.
 *
 * Compile & run against PAL (`VERSION=4, PAL=1`) and NTSC (`VERSION=2, PAL=0`):
 *   mkdir -p /tmp/pd-stubs && : > /tmp/pd-stubs/animations.h && : > /tmp/pd-stubs/sequences.h
 *   cc -std=c11 -funsigned-char -DMATCHING=0 -DPIRACYCHECKS=0 -DROM_SIZE=32 -DAVOID_UB=1 \
 *      -D_LANGUAGE_C=1 -DPLATFORM_64BIT=1 -DPAL=1 -DVERSION=4 \
 *      -I/tmp/pd-stubs -I$PD/include -I$PD/include/PR -I$PD/src/include \
 *      -I$PD/src/lib/ultra/audio -I$PD/port/include \
 *      games/perfect-dark/tools/probe-pd.c -o /tmp/probe-pd && /tmp/probe-pd
 */
#include <stddef.h>
#include <stdio.h>
#include <ultra64.h>
/* Skip build-time generated enum-only include lists (lang, pads, tiles). */
#define _IN_LANG_H
#define _IN_PADS_H
#define _IN_TILES_H
#include "constants.h"
#include "types.h"

int main(void) {
    printf("sizeof(g_vars)    = 0x%zx\n", sizeof(struct g_vars));
    printf("g_vars.lvframenum = 0x%zx\n", offsetof(struct g_vars, lvframenum));
    printf("g_vars.currentplayer = 0x%zx\n", offsetof(struct g_vars, currentplayer));
    printf("g_vars.tickmode   = 0x%zx\n", offsetof(struct g_vars, tickmode));
    printf("g_vars.stagenum   = 0x%zx\n", offsetof(struct g_vars, stagenum));
    printf("g_vars.in_cutscene = 0x%zx\n", offsetof(struct g_vars, in_cutscene));
    printf("player.prop       = 0x%zx\n", offsetof(struct player, prop));
    printf("player.bondhealth = 0x%zx\n", offsetof(struct player, bondhealth));
    printf("player.floorroom  = 0x%zx\n", offsetof(struct player, floorroom));
    printf("player.pausemode  = 0x%zx\n", offsetof(struct player, pausemode));
    printf("prop.type         = 0x%zx\n", offsetof(struct prop, type));
    printf("prop.pos          = 0x%zx\n", offsetof(struct prop, pos));
    printf("prop.rooms        = 0x%zx\n", offsetof(struct prop, rooms));
    printf("prop.chr          = 0x%zx\n", offsetof(struct prop, chr));
    printf("sizeof(chrdata)   = 0x%zx\n", sizeof(struct chrdata));
    printf("chrdata.chrnum    = 0x%zx\n", offsetof(struct chrdata, chrnum));
    printf("chrdata.headnum   = 0x%zx\n", offsetof(struct chrdata, headnum));
    printf("chrdata.actiontype = 0x%zx\n", offsetof(struct chrdata, actiontype));
    printf("chrdata.bodynum   = 0x%zx\n", offsetof(struct chrdata, bodynum));
    printf("chrdata.hidden    = 0x%zx\n", offsetof(struct chrdata, hidden));
    printf("chrdata.chrflags  = 0x%zx\n", offsetof(struct chrdata, chrflags));
    printf("chrdata.prop      = 0x%zx\n", offsetof(struct chrdata, prop));
    printf("chrdata.model     = 0x%zx\n", offsetof(struct chrdata, model));
    printf("chrdata.team      = 0x%zx\n", offsetof(struct chrdata, team));
    printf("chrdata.hidden2   = 0x%zx\n", offsetof(struct chrdata, hidden2));
    printf("chrdata.floorroom = 0x%zx\n", offsetof(struct chrdata, floorroom));
    return 0;
}
