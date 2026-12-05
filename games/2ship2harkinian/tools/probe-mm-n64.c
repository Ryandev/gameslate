/*
 * Struct offsets for the N64 Majora's Mask reader (games/2ship2harkinian/offsets-n64.ts), taken
 * from the zeldaret/mm decompilation's own headers (.claude/rules/memory-offsets.md). Compiled for
 * the MIPS o32 ABI the game uses; no code runs, the values are read from the assembly. Run from a
 * decomp checkout whose `make` output is byte-identical to the player's ROM (n64-us, decompressed).
 *
 *   clang-18 --target=mips-unknown-linux-gnu -mabi=32 -fno-pic -S -o - \
 *     -D_LANGUAGE_C -DF3DEX_GBI_2 -DF3DEX_GBI_PL -DGBI_DOWHILE -DMM_VERSION=N64_US \
 *     -D_MIPS_SZLONG=32 -Iinclude -Iinclude/libc -Isrc -Ibuild/n64-us -I. -Iextracted/n64-us \
 *     <gameslate>/games/2ship2harkinian/tools/probe-mm-n64.c | grep -A1 '^probe_'
 */
#include "z64play.h"
#include "z64save.h"
#include "z64actor.h"

#define P(name, value) const int probe_##name = (value)
#define SC(name, field) P(save_##name, (int)offsetof(SaveContext, field))
#define PS(name, field) P(play_##name, (int)offsetof(PlayState, field))
#define AC(name, field) P(actor_##name, (int)offsetof(Actor, field))

P(sizeof_SaveContext, sizeof(SaveContext));
P(sizeof_PlayState, sizeof(PlayState));
P(sizeof_Actor, sizeof(Actor));
P(sizeof_PermanentSceneFlags, sizeof(PermanentSceneFlags));
P(sizeof_CycleSceneFlags, sizeof(CycleSceneFlags));

SC(entrance, save.entrance);
SC(equippedMask, save.equippedMask);
SC(isFirstCycle, save.isFirstCycle);
SC(cutsceneIndex, save.cutsceneIndex);
SC(time, save.time);
SC(isNight, save.isNight);
SC(day, save.day);
SC(playerForm, save.playerForm);
SC(snowheadCleared, save.snowheadCleared);
SC(newf, save.saveInfo.playerData.newf);
SC(resetCount, save.saveInfo.playerData.threeDayResetCount);
SC(healthCapacity, save.saveInfo.playerData.healthCapacity);
SC(health, save.saveInfo.playerData.health);
SC(magicLevel, save.saveInfo.playerData.magicLevel);
SC(magic, save.saveInfo.playerData.magic);
SC(rupees, save.saveInfo.playerData.rupees);
SC(owlActivationFlags, save.saveInfo.playerData.owlActivationFlags);
SC(savedSceneId, save.saveInfo.playerData.savedSceneId);
SC(equipsButtonItems, save.saveInfo.equips.buttonItems);
SC(equipsMask, save.saveInfo.equips.equipment);
SC(invItems, save.saveInfo.inventory.items);
SC(invAmmo, save.saveInfo.inventory.ammo);
SC(invUpgrades, save.saveInfo.inventory.upgrades);
SC(invQuestItems, save.saveInfo.inventory.questItems);
SC(invDungeonItems, save.saveInfo.inventory.dungeonItems);
SC(invDungeonKeys, save.saveInfo.inventory.dungeonKeys);
SC(invStrayFairies, save.saveInfo.inventory.strayFairies);
SC(permSceneFlags, save.saveInfo.permanentSceneFlags);
SC(skullTokenCount, save.saveInfo.skullTokenCount);
SC(weekEventReg, save.saveInfo.weekEventReg);
SC(fileNum, fileNum);
SC(gameMode, gameMode);
SC(magicCapacity, magicCapacity);
SC(cycleSceneFlags, cycleSceneFlags);
P(permSceneFlags_chest, (int)offsetof(PermanentSceneFlags, chest));
P(permSceneFlags_collectible, (int)offsetof(PermanentSceneFlags, collectible));
P(cycleSceneFlags_collectible, (int)offsetof(CycleSceneFlags, collectible));

PS(stateMain, state.main);
PS(stateFrames, state.frames);
PS(sceneId, sceneId);
PS(playerFirst, actorCtx.actorLists[ACTORCAT_PLAYER].first);
PS(npcFirst, actorCtx.actorLists[ACTORCAT_NPC].first);
PS(enemyFirst, actorCtx.actorLists[ACTORCAT_ENEMY].first);
PS(propFirst, actorCtx.actorLists[ACTORCAT_PROP].first);
PS(itemActionFirst, actorCtx.actorLists[ACTORCAT_ITEMACTION].first);
PS(bossFirst, actorCtx.actorLists[ACTORCAT_BOSS].first);
PS(flagsChest, actorCtx.sceneFlags.chest);
PS(flagsCollect, actorCtx.sceneFlags.collectible);
PS(csState, csCtx.state);
PS(pauseState, pauseCtx.state);
PS(pauseDebug, pauseCtx.debugEditor);
PS(curRoomNum, roomCtx.curRoom.num);

AC(id, id);
AC(room, room);
AC(params, params);
AC(worldPos, world.pos);
AC(health, colChkInfo.health);
AC(shapeRotY, shape.rot.y);
AC(next, next);
AC(update, update);

/* Player_InBlockingCsMode (z_player_lib.c): what the game itself asks to know it's in a cutscene */
#include "z64player.h"
#define PL(name, field) P(player_##name, (int)offsetof(Player, field))
PL(stateFlags1, stateFlags1);
PL(stateFlags3, stateFlags3);
PL(csAction, csAction);
PS(transitionTrigger, transitionTrigger);
PS(transitionMode, transitionMode);
PS(isOverrideInputOn, actorCtx.isOverrideInputOn);
P(flags1_blocking, PLAYER_STATE1_DEAD | PLAYER_STATE1_200 | PLAYER_STATE1_20000000 | PLAYER_STATE1_1);
P(flags3_hookshot, PLAYER_STATE3_FLYING_WITH_HOOKSHOT);
P(trans_trigger_start, TRANS_TRIGGER_START);
P(trans_mode_off, TRANS_MODE_OFF);
P(sizeof_Player, sizeof(Player));
