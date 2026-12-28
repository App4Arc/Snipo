#!/bin/bash
# Real Supabase login + API servers on a throwaway local Postgres. Test only.
set -e
B=/usr/lib/postgresql/16/bin; D=/tmp/snipo-pg
[ -d $D ] && ! pg_isready -q -h /tmp -p 5499 && su postgres -c "$B/pg_ctl -D $D -o '-p 5499 -k /tmp' -w start >/dev/null"
if [ ! -d $D ]; then
  mkdir $D && chown postgres $D
  su postgres -c "$B/initdb -D $D -A trust -U postgres >/dev/null && $B/pg_ctl -D $D -o '-p 5499 -k /tmp' -w start >/dev/null"
  P="psql -h /tmp -p 5499 -U postgres -v ON_ERROR_STOP=1 -q"
  $P <<'S'
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;
create role supabase_auth_admin login createrole; create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
grant create on database postgres to supabase_auth_admin;
grant usage on schema auth, public to anon, authenticated;
S
fi
S=local-test-secret-at-least-32-characters-long
docker rm -f sn-auth sn-rest >/dev/null 2>&1 || true
TPL=""
[ -n "$CODES" ] && { (python3 -m http.server 9002 --bind 127.0.0.1 -d supabase/email >/dev/null 2>&1 & echo $! >/tmp/snipo-tpl.pid); sleep .7; }
[ -n "$CODES" ] && TPL="-e GOTRUE_MAILER_TEMPLATES_CONFIRMATION=http://127.0.0.1:9002/confirm-signup.html -e GOTRUE_MAILER_TEMPLATES_RECOVERY=http://127.0.0.1:9002/reset-password.html"
docker run -d --name sn-auth --network host $TPL -e GOTRUE_API_HOST=127.0.0.1 -e GOTRUE_API_PORT=9998 -e API_EXTERNAL_URL=http://127.0.0.1:9000/auth/v1 \
 -e GOTRUE_DB_DRIVER=postgres -e GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin@127.0.0.1:5499/postgres" -e GOTRUE_SITE_URL=http://localhost:3000 \
 -e GOTRUE_JWT_SECRET=$S -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
 -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=${AUTOCONFIRM:-true} -e GOTRUE_SMTP_HOST=127.0.0.1 -e GOTRUE_SMTP_PORT=2525 -e GOTRUE_SMTP_ADMIN_EMAIL=a@example.com \
 -e GOTRUE_SMTP_MAX_FREQUENCY=1s -e GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 -e GOTRUE_MAILER_URLPATHS_RECOVERY=/auth/v1/verify -e GOTRUE_MAILER_URLPATHS_CONFIRMATION=/auth/v1/verify supabase/gotrue:v2.184.0 >/dev/null
for i in $(seq 40); do curl -s --noproxy 127.0.0.1 127.0.0.1:9998/health >/dev/null && break; sleep .5; done
psql -h /tmp -p 5499 -U postgres -v ON_ERROR_STOP=1 -q -f supabase/schema.sql
docker run -d --name sn-rest --network host -e PGRST_DB_URI="postgres://authenticator@127.0.0.1:5499/postgres" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
 -e PGRST_JWT_SECRET=$S -e PGRST_SERVER_PORT=9999 -e PGRST_DB_MAX_ROWS=1000 postgrest/postgrest:v14.1 >/dev/null
sleep 2; docker ps --format '{{.Names}} {{.Status}}'
