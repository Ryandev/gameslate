/*
 * The fields Player_InBlockingCsMode reads, for 2 Ship 2 Harkinian 4.0.2 on Linux x64
 * (games/2ship2harkinian/offsets.ts), from 2Ship's own headers at tag 4.0.2 (acfd617). The first
 * three values reproduce the table already verified, as a check on the build setup. No code runs:
 *
 *   clang-18 --target=x86_64-linux-gnu -S -o - -DF3DEX_GBI_2 -DNON_MATCHING -DNON_EQUIVALENT \
 *     -DENABLE_OPENGL -Imm/include -Imm/include/PR -Imm/src -Ilibultraship/include -Imm \
 *     -Imm/2s2h -Imm/assets <this file> | grep -A1 '^probe_'
 */
#include "z64play.h"
#include "z64save.h"
#include "z64player.h"

#define P(name, value) const int probe_##name = (value)
#define PS(name, field) P(play_##name, (int)offsetof(PlayState, field))
#define PL(name, field) P(player_##name, (int)offsetof(Player, field))

/* checks against offsets.ts: 47592, 0x2580, 0x2198 */
P(sizeof_SaveContext, sizeof(SaveContext));
PS(csState, csCtx.state);
PS(npcActorFirst, actorCtx.actorLists[ACTORCAT_NPC].first);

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
P(sizeof_PlayState, sizeof(PlayState));
