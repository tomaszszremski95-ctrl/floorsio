#!/bin/bash
# Floorsio – własny serwer poczty dla floorsio.pl na tym serwerze: Postfix (odbiór i wysyłka) + Dovecot (skrzynki, IMAP)
# + rspamd (filtr spamu, podpis DKIM dla poczty wysyłanej z telefonu).
#   odbiór:              port 25  (rekord MX floorsio.pl -> ten serwer)
#   czytanie (telefon):  IMAP floorsio.pl:993, SSL
#   wysyłka (telefon):   SMTP floorsio.pl:465, SSL + logowanie
# Skrzynki i hasła: /var/lib/floorsio-mail/users – hasło ustawia panel administratora Floorsio (zakładka Skrzynka).
# Uruchamiaj jako root; można wielokrotnie. Poczty innych domen (vault3r.pl) nie zmienia – wysyła jak dotąd.
# Przed zmianami zapisuje kopię konfiguracji w /root/kopie-poczta-<data>.
set -euo pipefail
DOM=floorsio.pl
BOX=contact@$DOM
CERT=/etc/letsencrypt/live/$DOM
[ -r "$CERT/fullchain.pem" ] || { echo "Brak certyfikatu $CERT"; exit 1; }
for p in postfix dovecot-imapd dovecot-lmtpd dovecot-sieve rspamd redis-server; do dpkg -s "$p" >/dev/null 2>&1 || { echo "Brak pakietu $p"; exit 1; }; done

BK=/root/kopie-poczta-$(date +%Y%m%d-%H%M%S)
mkdir -p "$BK"; cp -a /etc/postfix "$BK/"; cp -a /etc/dovecot "$BK/"; cp -a /etc/rspamd/local.d "$BK/rspamd-local.d" 2>/dev/null || true
echo "== kopia konfiguracji: $BK"

echo "== użytkownik i katalogi poczty"
getent group vmail >/dev/null || groupadd -g 5000 vmail
getent passwd vmail >/dev/null || useradd -u 5000 -g vmail -d /var/vmail -s /usr/sbin/nologin -M vmail
install -d -o vmail -g vmail -m 0700 /var/vmail
install -d -o monter -g dovecot -m 0750 /var/lib/floorsio-mail
[ -e /var/lib/floorsio-mail/users ] || install -o monter -g dovecot -m 0640 /dev/null /var/lib/floorsio-mail/users
chown monter:dovecot /var/lib/floorsio-mail/users; chmod 0640 /var/lib/floorsio-mail/users

echo "== Dovecot"
# logowanie tylko skrzynkami z pliku Floorsio – bez kont systemowych serwera
sed -i 's/^!include auth-system.conf.ext/#!include auth-system.conf.ext  # Floorsio: wyłączone/' /etc/dovecot/conf.d/10-auth.conf
install -d -m 0755 /etc/dovecot/sieve
cat > /etc/dovecot/sieve/spam-do-spamu.sieve <<'EOF'
# wiadomości oznaczone przez rspamd jako spam trafiają do folderu Spam (Junk)
require ["fileinto"];
if header :contains "X-Spam" "Yes" {
  fileinto "Junk";
  stop;
}
EOF
cat > /etc/dovecot/local.conf <<EOF
# Floorsio – poczta domeny $DOM (plik z deploy/poczta-serwer.sh; zmiany rób tam)
protocols = imap lmtp
mail_driver = maildir
mail_home = /var/vmail/%{user | domain}/%{user | username}
mail_path = ~/Maildir
mail_inbox_path =
mail_uid = vmail
mail_gid = vmail
first_valid_uid = 5000
last_valid_uid = 5000
first_valid_gid = 5000
last_valid_gid = 5000

auth_mechanisms = plain login
passdb passwd-file {
  passwd_file_path = /var/lib/floorsio-mail/users
}
userdb passwd-file {
  passwd_file_path = /var/lib/floorsio-mail/users
}

ssl = required
ssl_server_cert_file = $CERT/fullchain.pem
ssl_server_key_file = $CERT/privkey.pem
ssl_min_protocol = TLSv1.2

service imap-login {
  inet_listener imap {
    port = 0
  }
  inet_listener imaps {
    port = 993
    ssl = yes
  }
}
service lmtp {
  unix_listener /var/spool/postfix/private/dovecot-lmtp {
    mode = 0600
    user = postfix
    group = postfix
  }
}
service auth {
  unix_listener /var/spool/postfix/private/auth {
    mode = 0660
    user = postfix
    group = postfix
  }
}

namespace inbox {
  mailbox Drafts {
    auto = subscribe
    special_use = \\Drafts
  }
  mailbox Sent {
    auto = subscribe
    special_use = \\Sent
  }
  mailbox Junk {
    auto = subscribe
    special_use = \\Junk
  }
  mailbox Trash {
    auto = subscribe
    special_use = \\Trash
  }
  mailbox Archive {
    auto = subscribe
    special_use = \\Archive
  }
}

protocol lmtp {
  # Dovecot 2.4 domyślnie obcina tu domenę (contact@floorsio.pl -> contact) – skrzynki są zapisane z domeną
  auth_username_format = %{user | lower}
  postmaster_address = postmaster@$DOM
  mail_plugins {
    sieve = yes
  }
}
sieve_script spam {
  type = before
  path = /etc/dovecot/sieve/spam-do-spamu.sieve
}
EOF
doveconf -n >/dev/null
sievec /etc/dovecot/sieve/spam-do-spamu.sieve
chmod 0644 /etc/dovecot/sieve/*

echo "== rspamd"
install -d -o _rspamd -g _rspamd -m 0750 /var/lib/rspamd/dkim
install -o _rspamd -g _rspamd -m 0600 /var/lib/monter/dkim-private.pem /var/lib/rspamd/dkim/$DOM.floorsio.key
cat > /etc/rspamd/local.d/worker-proxy.inc <<'EOF'
milter = yes;
bind_socket = "127.0.0.1:11332";
timeout = 120s;
upstream "local" {
  default = yes;
  self_scan = yes;
}
EOF
cat > /etc/rspamd/local.d/actions.conf <<'EOF'
reject = 15;
add_header = 6;
greylist = null;
EOF
echo 'enabled = false;' > /etc/rspamd/local.d/greylist.conf
echo 'servers = "127.0.0.1";' > /etc/rspamd/local.d/redis.conf
cat > /etc/rspamd/local.d/milter_headers.conf <<'EOF'
use = ["x-spamd-bar", "x-spam-level", "authentication-results"];
EOF
cat > /etc/rspamd/local.d/dkim_signing.conf <<EOF
# podpis DKIM tylko dla $DOM i tylko poczty wysyłanej po zalogowaniu (telefon, port 465);
# pocztę innych domen na tym serwerze podpisuje jak dotąd OpenDKIM
enabled = true;
sign_authenticated = true;
sign_local = false;
use_domain = "header";
allow_username_mismatch = true;
domain {
  $DOM {
    selector = "floorsio";
    path = "/var/lib/rspamd/dkim/$DOM.floorsio.key";
  }
}
EOF
rspamadm configtest >/dev/null

echo "== Postfix"
cat > /etc/postfix/floorsio-skrzynki <<EOF
$BOX OK
EOF
cat > /etc/postfix/floorsio-aliasy <<EOF
postmaster@$DOM $BOX
abuse@$DOM $BOX
kontakt@$DOM $BOX
noreply@$DOM $BOX
EOF
cat > /etc/postfix/floorsio-nadawcy <<EOF
$BOX $BOX
EOF
postconf -e \
  "myhostname = $DOM" \
  "inet_interfaces = all" \
  "smtpd_tls_cert_file = $CERT/fullchain.pem" \
  "smtpd_tls_key_file = $CERT/privkey.pem" \
  "smtpd_tls_security_level = may" \
  "smtpd_tls_auth_only = yes" \
  "smtpd_helo_required = yes" \
  "disable_vrfy_command = yes" \
  "virtual_mailbox_domains = $DOM" \
  "virtual_mailbox_maps = texthash:/etc/postfix/floorsio-skrzynki" \
  "virtual_alias_maps = texthash:/etc/postfix/floorsio-aliasy" \
  "virtual_transport = lmtp:unix:private/dovecot-lmtp" \
  "smtpd_sasl_type = dovecot" \
  "smtpd_sasl_path = private/auth" \
  "smtpd_sender_login_maps = texthash:/etc/postfix/floorsio-nadawcy" \
  "smtpd_relay_restrictions = permit_mynetworks permit_sasl_authenticated reject_unauth_destination" \
  "smtpd_milters = inet:127.0.0.1:8891, inet:127.0.0.1:11332" \
  "milter_protocol = 6" \
  "message_size_limit = 31457280"
postconf -M "465/inet=465 inet n - n - - smtpd"
postconf -P \
  "465/inet/syslog_name=postfix/submissions" \
  "465/inet/smtpd_tls_wrappermode=yes" \
  "465/inet/smtpd_tls_security_level=encrypt" \
  "465/inet/smtpd_sasl_auth_enable=yes" \
  "465/inet/smtpd_client_restrictions=permit_sasl_authenticated,reject" \
  "465/inet/smtpd_sender_restrictions=reject_sender_login_mismatch" \
  "465/inet/smtpd_relay_restrictions=permit_sasl_authenticated,reject" \
  "465/inet/milter_macro_daemon_name=ORIGINATING"
postfix check

echo "== fail2ban (blokada zgadywania haseł poczty)"
PU=$(systemctl list-units --type=service --all --no-legend 'postfix@*' | awk '{print $1}' | head -n1); PU=${PU:-postfix.service}
cat > /etc/fail2ban/jail.d/floorsio-poczta.local <<EOF
[postfix-sasl]
enabled = true
port = smtp,465
backend = systemd
journalmatch = _SYSTEMD_UNIT=$PU

[dovecot]
enabled = true
port = imaps
backend = systemd
journalmatch = _SYSTEMD_UNIT=dovecot.service
EOF

echo "== odnowienie certyfikatu przeładuje pocztę"
cat > /etc/letsencrypt/renewal-hooks/deploy/floorsio-poczta <<'EOF'
#!/bin/sh
systemctl reload postfix dovecot 2>/dev/null || true
EOF
chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/floorsio-poczta

echo "== uruchamiam"
systemctl restart rspamd dovecot
systemctl restart postfix
systemctl restart fail2ban
sleep 2
for s in dovecot postfix rspamd redis-server fail2ban; do
  systemctl is-active --quiet "$s" || { echo "Usługa $s nie działa"; systemctl --no-pager status "$s" | tail -n 30; exit 1; }
done

echo "== zapora: porty poczty"
ufw allow 25/tcp comment 'Poczta floorsio.pl - odbior' >/dev/null
ufw allow 465/tcp comment 'Poczta floorsio.pl - wysylka z telefonu' >/dev/null
ufw allow 993/tcp comment 'Poczta floorsio.pl - IMAP' >/dev/null

echo "GOTOWE: poczta $DOM działa na tym serwerze. Hasło skrzynki $BOX ustaw w panelu Floorsio (Skrzynka)."
