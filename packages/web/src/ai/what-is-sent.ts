/** CHAT-28: what leaves this device with a question, said where the AI is set up. The README,
 * PRINCIPLES.md and docs/safety.md say the same (tests/what-chat-sends.test.ts). */
export const WHAT_IS_SENT =
    'Each question sends your AI where you are, what you have, your progress, who is nearby, the map’s pins, what’s in the room, the guide’s lines about it, your notes from every area, and the last messages of the chat. Notes that look like a key are left out, but GameSlate can’t spot every secret: don’t keep passwords or keys in notes.';
