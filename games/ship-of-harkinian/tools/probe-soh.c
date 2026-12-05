/*
 * The fields Player_InBlockingCsMode reads, for Ship of Harkinian 9.1.2 on Linux x64
 * (games/ship-of-harkinian/offsets.ts), from SoH's own headers at tag 9.1.2 (0dc6989). The first
 * values reproduce the table already verified, as a check on the build setup. No code runs:
 *
 *   clang-18 --target=x86_64-linux-gnu -S -o - -DF3DEX_GBI_2 -DENABLE_OPENGL \
 *     -Isoh/include -Isoh/src -Ilibultraship/include -Isoh -Isoh/assets -I. \
 *     <this file> | grep -A1 '^probe_'
 */
#include "z64.h"
#include "z64player.h"

#define P(name, value) const int probe_##name = (value)
#define PS(name, field) P(play_##name, (int)offsetof(PlayState, field))
#define PL(name, field) P(player_##name, (int)offsetof(Player, field))

/* checks against offsets.ts: SaveContext 138240, csState, the npc list */
P(sizeof_SaveContext, sizeof(SaveContext));
PS(csState, csCtx.state);
PS(npcActorHead, actorCtx.actorLists[ACTORCAT_NPC].head);

PL(stateFlags1, stateFlags1);
PL(stateFlags3, stateFlags3);
PL(csAction, csAction);
P(sizeof_stateFlags3, sizeof(((Player*)0)->stateFlags3));
PS(transitionTrigger, transitionTrigger);
P(flags1_blocking, PLAYER_STATE1_DEAD | PLAYER_STATE1_IN_CUTSCENE | PLAYER_STATE1_LOADING);
P(flags3_hookshot, PLAYER_STATE3_FLYING_WITH_HOOKSHOT);
P(trans_trigger_start, TRANS_TRIGGER_START);
P(sizeof_PlayState, sizeof(PlayState));
