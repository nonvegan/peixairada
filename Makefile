# peixAIrada from a terminal (2026-11-27), in the checkout:
#   make install   the packages, the server as a login agent, the Mac app: the README's install in one (Linux: no app)
#   make server    the packages and the login agent alone (any browser is the board: scripts/launchd.sh open);
#                  on Linux a systemd user service (2026-11-28, scripts/systemd.sh)
#   make app       the Mac app alone, built and put in /Applications
#   make update    the board's Update now: signed commits fast-forwarded, only what they changed started again
.PHONY: help install server app update
help:
	@sed -n '2,6p' Makefile | cut -c3-
install: server app
server:
	npm ci
	scripts/launchd.sh install
app:
	@if [ "$$(uname -s)" = Darwin ]; then mac/build.sh install; \
	else echo "› the app is the Mac's alone: here the board is a browser's (scripts/launchd.sh open)"; fi
update:
	@node scripts/update.mjs
