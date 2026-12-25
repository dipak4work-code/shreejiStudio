# Reels Scheduler

Schedules and publishes reels to Instagram and Facebook for one photographer. Spring Boot 4.1
(Java 21) backend, PostgreSQL 18, React dashboard (later phase).

> Full documentation (deploy, runbook, Meta app review) arrives in phase 9. This is the quick start.

## Run locally — without Docker (Windows)

```powershell
.\scripts\dev.ps1 setup    # once: portable PostgreSQL 18 in tools\, database, backend\.env with a random key + owner password
.\scripts\dev.ps1 start    # start PostgreSQL on port 5432
.\scripts\dev.ps1 run      # backend on http://localhost:8085
.\scripts\dev.ps1 test     # all tests (real PostgreSQL; no Docker needed)
.\scripts\dev.ps1 stop
```

The owner sign-in is printed by `setup` and stored in `backend\.env`.

## Run locally — with Docker

```bash
cp .env.example .env       # fill in DB_PASSWORD, APP_ENCRYPTION_KEY, APP_OWNER_PASSWORD
docker compose up --build
```

## Tests

`mvn test` in `backend/`. Integration tests start a real PostgreSQL 18: Testcontainers when
Docker is available, otherwise an embedded PostgreSQL process. Force one with `TEST_DB=docker|embedded`.

## Useful URLs

| URL | What |
|---|---|
| `GET /actuator/health` | Health (public); `/actuator/health/liveness`, `/readiness` for probes |
| `GET /v3/api-docs` | OpenAPI spec |
| `/api/auth/*` | Sign-in, MFA, password (see `AuthController`) |
