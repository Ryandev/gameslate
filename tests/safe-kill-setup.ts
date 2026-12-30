import { safeKill } from './safe-kill.js';

/* before every test file (vitest.config.ts): no test can signal its own process group */
process.kill = safeKill(process.kill.bind(process));
