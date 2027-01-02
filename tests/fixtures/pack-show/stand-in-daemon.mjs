/* A stand-in for dist/mabel-demo.mjs in the tests of tools/pack-show.mjs (PACKSHOW-22, 26): it answers
 * /healthz, opens the socket the launch wrapper joins, and writes its pid and environment to the file
 * STAND_IN_NOTE names, so a test can read what it was given and whether it still runs. */
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';

fs.writeFileSync(
    process.env.STAND_IN_NOTE,
    JSON.stringify({ pid: process.pid, env: process.env }),
);
/* a daemon that will not stop: a test of a second signal (DEMO-89) */
if (process.env.STAND_IN_DEAF) process.on('SIGTERM', () => {});
net.createServer(socket => socket.on('error', () => {})).listen(process.env.MABEL_SOCK);
http
    .createServer((_request, response) => {
        response.end('ok');
    })
    .listen(Number(process.env.MABEL_PORT), '127.0.0.1');
