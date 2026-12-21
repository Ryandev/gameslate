import { runCli } from './run-cli.js';

/* The bundle's entry (scripts/bundle-daemon.mjs): the real daemon, on the OS this platform maps to.
 * It gives no OS, and never imports the demo's (OSPROC-16). */
runCli();
