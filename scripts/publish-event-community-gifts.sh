#!/usr/bin/env bash
# Run this saved file on the server with the exact release commit as its only argument.
set -euo pipefail
umask 077
exec </dev/null
gift_ref=${1:?Укажите коммит обновления}
if [[ ! "$gift_ref" =~ ^[a-f0-9]{7,40}$ ]]; then
  printf 'EVENT_COMMUNITY_GIFTS_NOT_STARTED: укажите хеш коммита из 7–40 символов.\n' >&2
  exit 1
fi
gift_checkout=${EVENT_GIFT_CHECKOUT:-/var/www/legalcareerist}
gift_backup=${EVENT_GIFT_BACKUP_ROOT:-/root/legalcareerist-bot-backups}
mkdir -p "$gift_backup"
gift_log="$gift_backup/event-community-gifts-20261209-last.log"
exec > >(tee "$gift_log") 2>&1
printf 'EVENT_COMMUNITY_GIFTS_STARTING: %s\n' "$gift_ref"
gift_stage=$(mktemp -d /tmp/event-community-gifts.XXXXXXXX)
gift_finish() {
  gift_status=$?
  trap - EXIT
  if ((gift_status == 0)); then rm -rf -- "$gift_stage"; else printf 'Установка не завершена. Журнал: %s\n' "$gift_log"; fi
  exit "$gift_status"
}
trap gift_finish EXIT
git -C "$gift_checkout" archive --format=tar --output="$gift_stage/release.tar" "$gift_ref" scripts/install-event-community-gifts.mjs scripts/lib/bot-runtime-settings.mjs scripts/lib/event-gift-roster-import.mjs updates/event-community-gifts
tar -xf "$gift_stage/release.tar" -C "$gift_stage"
test -s "$gift_stage/updates/event-community-gifts/manifest.json"
if [[ -n "${2:-}" ]]; then
  node "$gift_stage/scripts/install-event-community-gifts.mjs" --backup-root "$gift_backup" --roster-key "$2"
else
  node "$gift_stage/scripts/install-event-community-gifts.mjs" --backup-root "$gift_backup"
fi
