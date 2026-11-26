# Serviços locais MOVY

O Compose fornece PostgreSQL 18/PostGIS 3.7 e Redis 8.2. As portas são ligadas ao loopback e os volumes são persistentes. O Compose não inclui API, painel, provedor financeiro ou dados de demonstração.

## Ambiente validado neste ciclo

- Projeto Compose: `movy-cycle03`.
- PostgreSQL: `postgis/postgis:18-3.7`, publicado em `127.0.0.1:55432`.
- Redis: `redis:8.2`, publicado em `127.0.0.1:56379` com AOF habilitado.
- Health checks: ambos saudáveis após inicialização e reinício.
- Volumes persistentes: `movy-cycle03_postgres-data` e `movy-cycle03_redis-data`.
- O PostgreSQL local do host já ocupa a porta 5432 e foi deixado intacto.

`infrastructure/.env.local` contém somente credenciais aleatórias de desenvolvimento, está ignorado pelo Git e não deve ser copiado para issue, chat ou repositório. Para configurar outra máquina, copie `compose.env.template`, gere uma senha aleatória local e ajuste `POSTGRES_PORT`/`REDIS_PORT` se houver conflito. Para configurar a API, copie `.env.example` para `.env` e alinhe as URLs. Não compartilhe nenhum dos arquivos preenchidos.

## Comandos

Use o mesmo nome de projeto para localizar os volumes já existentes e não criar um segundo conjunto:

```powershell
docker compose --project-name movy-cycle03 --env-file infrastructure/.env.local -f infrastructure/compose.yaml ps
docker compose --project-name movy-cycle03 --env-file infrastructure/.env.local -f infrastructure/compose.yaml up -d postgres redis
docker compose --project-name movy-cycle03 --env-file infrastructure/.env.local -f infrastructure/compose.yaml ps
```

`up` inicia/reutiliza os serviços declarados. Não use `down -v`, `volume rm`, prune ou comandos de remoção. `down` sem `-v` também para os containers, então só use quando quiser interromper os serviços; os volumes devem permanecer.

## Bancos e migrations

O ambiente atual contém `movy_test` para integração e `movy_dev` para inicialização manual da API. Ambos têm duas migrations registradas e PostGIS 3.7.0 ativo. As URLs de teste devem apontar para loopback, banco com nome exatamente `movy_test` e Redis DB 0; o preflight recusa destinos diferentes. Os testes usam dados sintéticos. Eles podem deixar registros para inspeção; não limpar as bases manualmente.

```powershell
pnpm --filter @movy/api migration:show
pnpm --filter @movy/api migration:run
pnpm --filter @movy/api test:integration
```

O runner de migration exige `.env` da raiz. Defina `DATABASE_URL`, `MOVY_TEST_DATABASE_URL` e `MOVY_TEST_REDIS_URL` localmente conforme `.env.example`. Não use uma URL de produção.

## Limitações conhecidas

A fila BullMQ `domain-events` mantém 13 jobs failed de atividade de desenvolvimento. Oito são mensagens antigas sem payload/ID de outbox correspondente; cinco apontam para eventos sintéticos já dead-lettered. Todos foram preservados, sem retry ou purge. O teste que inicializa a API verifica a fila compartilhada por leitura e não inicia worker/scheduler; os testes de fila usam nomes isolados. A outbox verifica jobs pendentes de cinco em cinco minutos e re-enfileira com o mesmo ID somente se o job tiver desaparecido; a integração dessa recuperação usa uma fila aleatória isolada.

Em ambientes implantados, configurar rede privada, TLS/autenticação de banco e Redis, secret manager, métricas, alertas, backups/PITR e restauração testada. As imagens do Compose usam tags estáveis de versão; pinagem por digest para publicação requer revisão separada.
