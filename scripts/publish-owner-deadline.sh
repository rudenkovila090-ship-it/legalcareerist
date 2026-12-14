#!/usr/bin/env bash
set -euo pipefail
umask 077
exec </dev/null
[[ $# -eq 5 && "$1" =~ ^[a-f0-9]{8,40}$ ]] || { printf 'Нужен коммит и четыре номера.\n' >&2; exit 1; }
task_checkout=${OWNER_DEADLINE_CHECKOUT:-/var/www/legalcareerist}
task_backup=${OWNER_DEADLINE_BACKUP_ROOT:-/root/legalcareerist-bot-backups}
mkdir -p "$task_backup"
task_log="$task_backup/owner-deadline-20261220-last.log"
exec > >(tee "$task_log") 2>&1
task_stage=$(mktemp -d /tmp/owner-deadline.XXXXXXXX)
task_finish(){ task_status=$?; trap - EXIT; if ((task_status==0)); then rm -rf -- "$task_stage"; else printf 'Проверьте журнал: %s\n' "$task_log"; fi; exit "$task_status"; }
trap task_finish EXIT
git -C "$task_checkout" archive --format=tar --output="$task_stage/release.tar" "$1" scripts/install-owner-deadline.mjs scripts/lib/bot-runtime-settings.mjs updates/owner-deadline
tar -xf "$task_stage/release.tar" -C "$task_stage"
node "$task_stage/scripts/install-owner-deadline.mjs" --backup-root "$task_backup" "$2" "$3" "$4" "$5"
