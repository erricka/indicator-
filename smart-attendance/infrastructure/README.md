# Infrastructure

| Folder | Contents |
|---|---|
| [`docker/`](docker) | Dockerfiles for the API and the HR web app, nginx config, `docker-compose.yml` for the whole stack, `.env.example`. |
| [`deployment/`](deployment) | Production guide, and the backup / restore scripts for the central and every company database. |

Quick start on one machine:

```bash
cd infrastructure/docker && cp .env.example .env
```

Fill in `APP_KEY` (see the comment in `.env`) and `DB_PASSWORD`, then:

```bash
docker compose up -d --build
```

The web app and API are on http://localhost:8080. Create the platform owner with
`docker compose exec api su-exec www-data php artisan platform:owner you@example.com`.
Read [`deployment/README.md`](deployment/README.md) before going to production.
