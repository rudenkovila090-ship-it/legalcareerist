#!/usr/bin/env bash
set -euo pipefail
umask 077
exec </dev/null
task_ref=${1:?Укажите коммит}
[[ "$task_ref" =~ ^[a-f0-9]{8,40}$ ]] || { printf 'Некорректный коммит.\n' >&2; exit 1; }
[[ $# -eq 5 ]] || { printf 'Нужны четыре номера получателей.\n' >&2; exit 1; }
task_checkout=${BANK_GRACE_CHECKOUT:-/var/www/legalcareerist}
task_backup=${BANK_GRACE_BACKUP_ROOT:-/root/legalcareerist-bot-backups}
mkdir -p "$task_backup"
task_log="$task_backup/bank-grace-and-four-20261214-last.log"
exec > >(tee "$task_log") 2>&1
task_stage=$(mktemp -d /tmp/bank-grace.XXXXXXXX)
task_finish() {
  task_status=$?
  trap - EXIT
  if ((task_status==0)); then rm -rf -- "$task_stage"; else printf 'Операция завершилась с ошибкой. Журнал: %s\n' "$task_log"; fi
  exit "$task_status"
}
trap task_finish EXIT
git -C "$task_checkout" archive --format=tar --output="$task_stage/release.tar" "$task_ref" scripts/install-bank-grace-fix.mjs scripts/notify-four-renewal.mjs scripts/lib/bot-runtime-settings.mjs
tar -xf "$task_stage/release.tar" -C "$task_stage"
node "$task_stage/scripts/install-bank-grace-fix.mjs" --backup-root "$task_backup"
node "$task_stage/scripts/notify-four-renewal.mjs" --send "$2" "$3" "$4" "$5"
