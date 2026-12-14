#!/bin/bash
# Instalacja / aktualizacja Monter Podłóg na serwerze (uruchamia wgraj-na-serwer.ps1: sudo bash install-monter.sh).
# Dotyka tylko: /var/www/monter, /opt/monter, /var/lib/monter, usługi monter-api i strony nginx monter.vault3r.pl.
set -euo pipefail
DOMAIN=monter.vault3r.pl
SRC=/tmp/monter-deploy
PORT=3077

NODE=$(command -v node || true)
if [ -z "$NODE" ]; then echo "BLAD: na serwerze nie ma Node.js"; exit 3; fi
"$NODE" -e 'process.exit(+process.versions.node.split(".")[0] >= 18 ? 0 : 1)' || { echo "BLAD: Node $($NODE -v) jest za stary (potrzebny 18+)"; exit 3; }

# port 3077 nie może być zajęty przez coś innego
if ss -ltnp 2>/dev/null | grep -q ":$PORT " && ! ss -ltnp 2>/dev/null | grep ":$PORT " | grep -q node; then
  echo "BLAD: port $PORT jest zajęty przez inny program"; ss -ltnp | grep ":$PORT "; exit 4
fi

echo "== pliki aplikacji -> /var/www/monter"
mkdir -p /var/www/monter
# archiwum z Windowsa niesie uprawnienia 777 – bez nich: pliki tylko do odczytu dla wszystkich poza root
tar --no-same-owner --no-same-permissions -xzf "$SRC/web.tgz" -C /var/www/monter
chown -R root:root /var/www/monter
chmod -R u=rwX,go=rX /var/www/monter

echo "== serwer kont -> /opt/monter (usługa monter-api, dane w /var/lib/monter)"
id monter >/dev/null 2>&1 || useradd --system --home-dir /var/lib/monter --no-create-home --shell /usr/sbin/nologin monter
mkdir -p /opt/monter /var/lib/monter
install -m 644 "$SRC/monter-api.mjs" /opt/monter/monter-api.mjs
install -m 644 "$SRC/mailbox.mjs" /opt/monter/mailbox.mjs
chown -R monter:monter /var/lib/monter
chmod 700 /var/lib/monter
sed "s#__NODE__#$NODE#" "$SRC/monter-api.service" > /etc/systemd/system/monter-api.service
systemctl daemon-reload
systemctl enable monter-api >/dev/null 2>&1
systemctl restart monter-api
for i in 1 2 3 4 5 6 7 8 9 10; do curl -fsS "http://127.0.0.1:$PORT/api/status" >/dev/null 2>&1 && break; sleep 1; done
echo -n "API: "; curl -fsS "http://127.0.0.1:$PORT/api/status"; echo

echo "== kopie zapasowe (codziennie, /var/backups/floorsio, 14 dni)"
# grupa użytkownika, który wgrywa (sudo) – może pobrać kopię przez scp na swój komputer
BGROUP=$(id -gn "${SUDO_USER:-root}" 2>/dev/null || echo root)
install -m 755 "$SRC/floorsio-backup.sh" /usr/local/sbin/floorsio-backup
sed "s#__GROUP__#$BGROUP#" "$SRC/floorsio-backup.service" > /etc/systemd/system/floorsio-backup.service
install -m 644 "$SRC/floorsio-backup.timer" /etc/systemd/system/floorsio-backup.timer
systemctl daemon-reload
systemctl enable --now floorsio-backup.timer >/dev/null 2>&1
[ -e /var/backups/floorsio/floorsio-najnowsza.tgz ] || systemctl start floorsio-backup.service || echo "UWAGA: pierwsza kopia się nie udała – journalctl -u floorsio-backup"

echo "== nginx"
# wspólne nagłówki ochronne (dołącza je patch-nginx.mjs); zmiana samego pliku też wymaga przeładowania nginx
SNIP=/etc/nginx/snippets/floorsio-headers.conf
SNIP_CHANGED=0
if ! cmp -s "$SRC/floorsio-headers.conf" "$SNIP"; then
  mkdir -p /etc/nginx/snippets
  [ -e "$SNIP" ] && cp -p "$SNIP" "/root/floorsio-headers.conf.bak"
  install -m 644 "$SRC/floorsio-headers.conf" "$SNIP"; SNIP_CHANGED=1
fi
if [ ! -e "/etc/nginx/sites-available/$DOMAIN" ]; then
  install -m 644 "$SRC/$DOMAIN.conf" "/etc/nginx/sites-available/$DOMAIN"
  ln -sf "/etc/nginx/sites-available/$DOMAIN" "/etc/nginx/sites-enabled/$DOMAIN"
  if nginx -t 2>&1; then systemctl reload nginx; echo "strona $DOMAIN dodana"; else
    rm -f "/etc/nginx/sites-enabled/$DOMAIN" "/etc/nginx/sites-available/$DOMAIN"; echo "BLAD: nginx -t nie przeszedł – wycofano zmianę"; exit 5; fi
  echo "== HTTPS (certbot)"
  certbot --nginx -d "$DOMAIN" --redirect --non-interactive || echo "UWAGA: certbot nie wystawił certyfikatu – strona działa po http, sprawdź komunikat"
else
  SITE="/etc/nginx/sites-available/$DOMAIN"
  # poprawki strony (zachowują to, co dopisał certbot): /k/ -> Node, access_log off (bez adresów IP w dzienniku)
  cp -p "$SITE" "/root/$DOMAIN.nginx.bak"
  if OUT=$("$NODE" "$SRC/patch-nginx.mjs" "$SITE"); then
    if [ "$OUT" = "bez zmian" ]; then echo "strona nginx – bez zmian"
    elif nginx -t 2>&1; then systemctl reload nginx; echo "nginx: $OUT"
    else cp -p "/root/$DOMAIN.nginx.bak" "$SITE"; nginx -t >/dev/null 2>&1 && systemctl reload nginx; echo "BLAD: nginx -t nie przeszedł – przywrócono poprzednią konfigurację"; exit 5; fi
  else
    cp -p "/root/$DOMAIN.nginx.bak" "$SITE"; echo "BLAD: nie udało się poprawić strony nginx – bez zmian"; exit 5
  fi
fi

echo "== floorsio.pl"
NEW=floorsio.pl
if [ -e "/etc/nginx/sites-available/$NEW" ]; then
  echo "strona $NEW jest już włączona"
  NSITE="/etc/nginx/sites-available/$NEW"
  cp -p "$NSITE" "/root/$NEW.nginx.bak"
  if OUT=$("$NODE" "$SRC/patch-nginx.mjs" "$NSITE"); then
    if [ "$OUT" = "bez zmian" ]; then echo "$NEW nginx – bez zmian"
    elif nginx -t 2>&1; then systemctl reload nginx; echo "$NEW nginx: $OUT"
    else cp -p "/root/$NEW.nginx.bak" "$NSITE"; nginx -t >/dev/null 2>&1 && systemctl reload nginx; echo "BLAD: nginx -t nie przeszedł dla $NEW – przywrócono"; fi
  else cp -p "/root/$NEW.nginx.bak" "$NSITE"; echo "UWAGA: nie udało się poprawić $NEW – bez zmian"; fi
else
  # (|| true: brak domeny w DNS to nie błąd – przy set -e/pipefail przerwałby instalację)
  MYIPS=$(ip -4 -o addr show scope global 2>/dev/null | awk '{print $4}' | cut -d/ -f1 || true)
  DNSIP=$({ getent ahostsv4 "$NEW" 2>/dev/null || true; } | awk '{print $1}' | sort -u)
  if [ -n "$DNSIP" ] && echo "$MYIPS" | grep -qxF "$(echo "$DNSIP" | head -n1)"; then
    install -m 644 "$SRC/$NEW.conf" "/etc/nginx/sites-available/$NEW"
    ln -sf "/etc/nginx/sites-available/$NEW" "/etc/nginx/sites-enabled/$NEW"
    if nginx -t 2>&1; then
      systemctl reload nginx; echo "strona $NEW dodana"
      WWW=""; getent ahostsv4 "www.$NEW" >/dev/null 2>&1 && WWW="-d www.$NEW"
      certbot --nginx -d "$NEW" $WWW --redirect --non-interactive || echo "UWAGA: certbot nie wystawił certyfikatu dla $NEW – sprawdź komunikat"
    else
      rm -f "/etc/nginx/sites-enabled/$NEW" "/etc/nginx/sites-available/$NEW"; nginx -t >/dev/null 2>&1 && systemctl reload nginx
      echo "BLAD: nginx -t nie przeszedł dla $NEW – wycofano"
    fi
  else
    echo "$NEW: czekam na DNS (domena wskazuje na: ${DNSIP:-nic}) – strona włączy się sama przy następnym wdrożeniu"
  fi
fi

if [ "$SNIP_CHANGED" = 1 ]; then
  if nginx -t 2>&1; then systemctl reload nginx; echo "nginx: nagłówki ochronne zaktualizowane"
  else [ -e /root/floorsio-headers.conf.bak ] && cp -p /root/floorsio-headers.conf.bak "$SNIP"; nginx -t >/dev/null 2>&1 && systemctl reload nginx; echo "BLAD: nagłówki ochronne – nginx -t nie przeszedł, przywrócono"; fi
fi
rm -rf "$SRC"
if [ -f /var/lib/monter/setup-code.txt ]; then echo "KOD_ADMINA: $(cat /var/lib/monter/setup-code.txt)"; fi
echo "GOTOWE: https://$DOMAIN"
