/*
 * Struct offsets for the N64 Ocarina of Time reader (games/ship-of-harkinian/offsets-n64.ts),
 * taken from the zeldaret/oot decompilation's own headers (.claude/rules/memory-offsets.md).
 * Compiled for the MIPS o32 ABI the game uses; no code runs, the values are read from the
 * assembly. Run from a decomp checkout whose `make VERSION=ntsc-1.2 REGION=US compress` output is
 * byte-identical to the player's ROM (the Makefile defaults 1.2 to the Japanese build). The US and
 * JP 1.2 builds give the same values.
 *
 *   clang-18 --target=mips-unknown-linux-gnu -mabi=32 -fno-pic -S -o - \
 *     -DPLATFORM_N64=1 -DPLATFORM_GC=0 -DPLATFORM_IQUE=0 -DOOT_VERSION=NTSC_1_2 \
 *     -DOOT_REVISION=2 -DOOT_REGION=REGION_US -DLIBULTRA_VERSION=LIBULTRA_VERSION_I \
 *     -DLIBULTRA_PATCH=1 -DDEBUG_FEATURES=0 -DNDEBUG -DF3DEX_GBI_2 -D_LANGUAGE_C \
 *     -Iinclude -Iinclude/libc -Ibuild/ntsc-1.2 -Iextracted/ntsc-1.2 -I. \
 *     <gameslate>/games/ship-of-harkinian/tools/probe-oot-n64.c | grep -A1 '^probe_'
 */
#include "play_state.h"
#include "save.h"
#include "actor.h"
#include "array_count.h"

#define P(name, value) const int probe_##name = (value)
#define SC(name, field) P(save_##name, (int)offsetof(SaveContext, field))
#define PS(name, field) P(play_##name, (int)offsetof(PlayState, field))
#define AC(name, field) P(actor_##name, (int)offsetof(Actor, field))

P(sizeof_SaveContext, sizeof(SaveContext));
P(sizeof_PlayState, sizeof(PlayState));
P(sizeof_Actor, sizeof(Actor));
P(sizeof_SavedSceneFlags, sizeof(SavedSceneFlags));
P(sceneFlags_count, ARRAY_COUNT(((SaveInfo*)0)->sceneFlags));

SC(entranceIndex, save.entranceIndex);
SC(linkAge, save.linkAge);
SC(dayTime, save.dayTime);
SC(newf, save.info.playerData.newf);
SC(healthCapacity, save.info.playerData.healthCapacity);
SC(health, save.info.playerData.health);
SC(magicLevel, save.info.playerData.magicLevel);
SC(magic, save.info.playerData.magic);
SC(rupees, save.info.playerData.rupees);
SC(bgsFlag, save.info.playerData.bgsFlag);
SC(savedSceneId, save.info.playerData.savedSceneId);
SC(buttonItems, save.info.equips.buttonItems);
SC(items, save.info.inventory.items);
SC(equipment, save.info.inventory.equipment);
SC(upgrades, save.info.inventory.upgrades);
SC(questItems, save.info.inventory.questItems);
SC(dungeonItems, save.info.inventory.dungeonItems);
SC(dungeonKeys, save.info.inventory.dungeonKeys);
SC(gsTokens, save.info.inventory.gsTokens);
SC(sceneFlags, save.info.sceneFlags);
SC(gsFlags, save.info.gsFlags);
SC(eventChkInf, save.info.eventChkInf);
SC(itemGetInf, save.info.itemGetInf);
SC(fileNum, fileNum);
SC(gameMode, gameMode);
SC(sceneLayer, sceneLayer);
SC(magicCapacity, magicCapacity);
P(sceneFlags_chest, (int)offsetof(SavedSceneFlags, chest));
P(sceneFlags_collect, (int)offsetof(SavedSceneFlags, collect));

PS(stateMain, state.main);
PS(stateFrames, state.frames);
PS(sceneId, sceneId);
PS(playerHead, actorCtx.actorLists[ACTORCAT_PLAYER].head);
PS(npcHead, actorCtx.actorLists[ACTORCAT_NPC].head);
PS(enemyHead, actorCtx.actorLists[ACTORCAT_ENEMY].head);
PS(propHead, actorCtx.actorLists[ACTORCAT_PROP].head);
PS(itemActionHead, actorCtx.actorLists[ACTORCAT_ITEMACTION].head);
PS(bossHead, actorCtx.actorLists[ACTORCAT_BOSS].head);
PS(flagsChest, actorCtx.flags.chest);
PS(flagsCollect, actorCtx.flags.collect);
PS(csState, csCtx.state);
PS(pauseState, pauseCtx.state);
PS(curRoomNum, roomCtx.curRoom.num);

AC(id, id);
AC(room, room);
AC(params, params);
AC(worldPos, world.pos);
AC(shapeRotY, shape.rot.y);
AC(next, next);
AC(update, update);

/* Player_InBlockingCsMode (z_player_lib.c): the game's own test for "the player has no control"
 * (its magic-spell clause left out: casting isn't a cutscene) */
#include "player.h"
#define PL(name, field) P(player_##name, (int)offsetof(Player, field))
PL(stateFlags1, stateFlags1);
PL(stateFlags3, stateFlags3);
PL(csAction, csAction);
PS(transitionTrigger, transitionTrigger);
P(flags1_blocking, PLAYER_STATE1_DEAD | PLAYER_STATE1_29 | PLAYER_STATE1_0);
P(flags3_hookshot, PLAYER_STATE3_FLYING_WITH_HOOKSHOT);
P(trans_trigger_start, TRANS_TRIGGER_START);
P(sizeof_Player, sizeof(Player));
