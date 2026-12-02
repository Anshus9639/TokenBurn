# Backup and restore

Two things must be backed up together:

1. **PostgreSQL** — all usage, pricing, projects, keys, governance and audit data.
2. **Secrets** — `.env` (at minimum `AUTH_SECRET`, `ENCRYPTION_KEY`, `POSTGRES_PASSWORD`) and, until
   setup completes, the `.data/setup-token` file. Losing `ENCRYPTION_KEY` makes stored provider
   credentials unreadable.

Encrypt backups at rest and store them somewhere the app host cannot delete. Test a restore before
you need one.

## Logical backup (recommended)

The `postgres:16-alpine` image ships `pg_dump`. Write the archive inside the container, then copy it
out:

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
docker compose exec db pg_dump -U tokenburn -d tokenburn --format=custom --file=/tmp/tokenburn-$STAMP.dump
docker compose cp db:/tmp/tokenburn-$STAMP.dump ./tokenburn-$STAMP.dump
docker compose exec db rm /tmp/tokenburn-$STAMP.dump
```

A plain SQL dump also works (`--format=plain`), but the custom format supports selective restore and
parallel restore.

Back up the environment separately, encrypted:

```bash
age -p -o tokenburn-env-$STAMP.age .env        # or gpg / your secret store
```

If setup is still pending, include `.data/setup-token`:

```bash
docker compose cp app:/app/.data/setup-token ./setup-token-$STAMP
```

## Physical backup (volume snapshot)

For a single host you can snapshot the named volume after stopping writes:

```bash
docker compose stop app
docker run --rm \
  -v tokenburn_tokenburn-db:/data:ro \
  -v "$PWD":/backup \
  alpine tar czf /backup/tokenburn-db-$STAMP.tar.gz -C /data .
docker compose start app
```

This is faster for large databases but is only safe while the database is stopped. Prefer `pg_dump`
if you need an online backup.

## Restore

### Into a fresh stack

1. Stop the app so it cannot write during the restore:

   ```bash
   docker compose down          # keeps volumes
   docker compose up -d db      # database only
   ```

2. If the target database is not empty, drop and recreate it (destructive):

   ```bash
   docker compose exec db psql -U tokenburn -d postgres -c 'DROP DATABASE tokenburn WITH (FORCE);'
   docker compose exec db psql -U tokenburn -d postgres -c 'CREATE DATABASE tokenburn OWNER tokenburn;'
   ```

3. Restore the archive:

   ```bash
   docker compose cp ./tokenburn-$STAMP.dump db:/tmp/restore.dump
   docker compose exec db pg_restore -U tokenburn -d tokenburn --clean --if-exists /tmp/restore.dump
   ```

4. Start the app and confirm migrations are current:

   ```bash
   docker compose up -d app
   docker compose exec app node scripts/migrate.mjs
   ```

5. Restore `.env` (same `ENCRYPTION_KEY` as the backup) before starting the app if it changed.

### From a volume tarball

```bash
docker compose down
docker run --rm \
  -v tokenburn_tokenburn-db:/data \
  -v "$PWD":/backup \
  alpine sh -c 'rm -rf /data/* && tar xzf /backup/tokenburn-db-$STAMP.tar.gz -C /data'
docker compose up -d
```

## Verify the restore

Compare row counts and the total cost before and after. The totals must match exactly.

```bash
docker compose exec db psql -U tokenburn -d tokenburn -c "
  select
    (select count(*) from users)        as users,
    (select count(*) from projects)     as projects,
    (select count(*) from usage_events) as events,
    (select count(*) from gateway_requests) as gateway_requests,
    (select coalesce(sum(cost_usd), 0) from usage_events) as spend;
"
```

Then open the app, sign in, and confirm the dashboard month-to-date spend matches the previous
instance. Send one test event and confirm it is priced and attributed.

## Retention

The community edition does not delete data automatically. Suggested retention and pruning guidance is
in [`security-review.md`](./security-review.md#logging-retention-and-privacy). Always take a backup
before pruning, and never delete pricing rows that historical events reference.

## Checklist

- [ ] `pg_dump` archive created and copied off-host.
- [ ] `.env` backed up encrypted; `ENCRYPTION_KEY` stored with the database backup.
- [ ] Restore tested into a clean volume and counts/costs match.
- [ ] Backup schedule and retention documented for your operator runbook.
- [ ] Restore credentials rotated if a backup was exposed.
