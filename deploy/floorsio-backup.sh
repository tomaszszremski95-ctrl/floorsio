#!/bin/bash
# Codzienna kopia danych Floorsio (uruchamia floorsio-backup.timer). Instaluje ją deploy/install-monter.sh.
# Kopiuje: konta i zaszyfrowane zlecenia, skrzynkę contact@ (hasła i poczta), klucz DKIM.
# Trzyma 14 ostatnich kopii w /var/backups/floorsio; najnowsza ma też nazwę floorsio-najnowsza.tgz
# (tę pobiera na komputer deploy/pobierz-kopie.ps1). Grupa BACKUP_GROUP może je czytać – tylko do pobrania przez scp.
set -euo pipefail
DIR=/var/backups/floorsio
KEEP=14
GROUP="${BACKUP_GROUP:-root}"
install -d -m 750 -o root -g "$GROUP" "$DIR"
STAMP=$(date +%F)
OUT="$DIR/floorsio-$STAMP.tgz"
TMP="$OUT.tmp"
umask 027
PATHS=()
for p in /var/lib/monter /var/lib/floorsio-mail /var/vmail /var/lib/rspamd/dkim; do [ -e "$p" ] && PATHS+=("${p#/}"); done
tar -czf "$TMP" -C / "${PATHS[@]}"
tar -tzf "$TMP" >/dev/null   # archiwum musi dać się odczytać
chgrp "$GROUP" "$TMP"; chmod 640 "$TMP"
mv -f "$TMP" "$OUT"
ln -sfn "$(basename "$OUT")" "$DIR/floorsio-najnowsza.tgz"
ls -1t "$DIR"/floorsio-20*.tgz | tail -n +$((KEEP + 1)) | xargs -r rm -f
echo "kopia: $OUT ($(du -h "$OUT" | cut -f1))"
