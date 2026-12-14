# gs-game's X tools for a headless gamescope's Xwayland: find a window, send it a key, grab it.
# Built once, user-level, by the deploy (tools/deploy-chimeraos.mjs); run with --network none.
# alpine:3.21, pinned by digest
FROM docker.io/library/alpine@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab
RUN apk add --no-cache xdotool xwd imagemagick
