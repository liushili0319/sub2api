#!/bin/sh
set -e

# Fix data directory permissions when running as root.
# Docker named volumes / host bind-mounts may be owned by root,
# preventing the non-root sub2api user from writing files.
if [ "$(id -u)" = "0" ]; then
    mkdir -p /app/data
    # Use || true to avoid failure on read-only mounted files (e.g. config.yaml:ro)
    chown -R sub2api:sub2api /app/data 2>/dev/null || true
    if [ -d /app/bin ]; then
        chown sub2api:sub2api /app/bin
    fi
    # Re-invoke this script as sub2api so the flag-detection below
    # also runs under the correct user.
    exec su-exec sub2api "$0" "$@"
fi

# Compatibility: if the first arg looks like a flag (e.g. --help),
# prepend the default binary so it behaves the same as the old
# ENTRYPOINT ["/app/sub2api"] style.
case "${1:-}" in
    ''|-*) set -- /app/sub2api "$@" ;;
esac

if [ "$1" = /app/sub2api ] && [ -d /app/bin ]; then
    # Seed the mounted program directory once, then let the updater replace its copy.
    if [ ! -e /app/bin/sub2api ]; then
        tmp=$(mktemp /app/bin/.sub2api-seed.XXXXXX)
        trap 'rm -f "$tmp"' EXIT
        cp /app/sub2api "$tmp"
        chmod 755 "$tmp"
        mv "$tmp" /app/bin/sub2api
        trap - EXIT
    fi
    shift
    set -- /app/bin/sub2api "$@"
fi

exec "$@"
