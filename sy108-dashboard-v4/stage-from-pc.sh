#!/bin/sh
set -eu
case "${1:-}" in
    '') action='' ;;
    --rollback) action='--rollback' ;;
    *) echo 'Usage: sh stage-from-pc.sh [--rollback]' >&2; exit 2 ;;
esac
[ "$#" -le 1 ] || exit 2
cd "$(dirname "$0")"
umask 077
archive=$(mktemp)
trap 'rm -f "$archive"' EXIT
tar -czf "$archive" baseline payload deploy.py
ssh -T -o ConnectTimeout=6 root@192.168.66.1 "action=$action;"'
    set -eu
    umask 077
    stage=$(mktemp -d /tmp/sy108-dashboard.XXXXXX)
    trap '\''rm -rf "$stage"'\'' EXIT
    cd "$stage"
    tar -xzf -
    python3 deploy.py $action
' < "$archive"
