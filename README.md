# MOVY

Monorepo da plataforma de mobilidade urbana MOVY, com lançamento inicial planejado para Caruaru, Pernambuco.

## Estado do projeto

A Fase 0 foi concluída. A Fase 1 — Fundação do Backend foi implementada e validada localmente, incluindo API, autenticação/RBAC, auditoria, outbox com reconciliação de jobs ausentes, ledger sem movimentação real e testes com PostgreSQL/PostGIS e Redis. O Ciclo 05 reforçou TLS em produção também no CLI de migrations e tornou explícita a política CORS. A Fase 1 permanece PARCIAL até revisão do proprietário e execução do CI no GitHub. O repositório remoto é público; as mudanças estão em commits locais e não foram enviadas.

## Estrutura

- `apps/mobile`: Android/iOS com Expo e React Native (fundação, sem telas de produto).
- `apps/admin` e `apps/website`: Next.js (fundação, sem telas fictícias).
- `services/api`: API modular NestJS.
- `packages/`: contratos, validação, cliente, design system, configuração e núcleo financeiro.
- `infrastructure/`: Compose local de PostgreSQL/PostGIS e Redis.
- `docs/`: arquitetura, modelo de dados, segurança, ambiente, decisões, status e roadmap.

## Requisitos locais

- Node.js 24.21.0 e pnpm 11.25.0; Turborepo 2.11.13.
- API: NestJS 12.6.0, TypeScript 5.9.3, TypeORM 1.1.3 e BullMQ 6.7.10.
- PostgreSQL 18 + PostGIS 3.7 e Redis 8.2 para a API e testes de integração.
- Docker Desktop 4.100.1, Docker Engine/CLI 29.9.3 e Compose 5.7.1 no ambiente validado.

## Preparar ambiente local

Instale dependências com `pnpm install --frozen-lockfile`. Copie `.env.example` para `.env` e configure valores somente locais. Para Compose, copie `infrastructure/compose.env.template` para `infrastructure/.env.local` e defina uma senha aleatória; alinhe as URLs locais da API. Os dois arquivos de ambiente são ignorados pelo Git.

No ambiente deste ciclo, PostgreSQL/Redis estão ligados somente ao loopback nas portas 55432/56379 e usam o projeto Compose `movy-cycle03`. Para iniciar/consultar esses mesmos serviços:

```powershell
docker compose --project-name movy-cycle03 --env-file infrastructure/.env.local -f infrastructure/compose.yaml up -d postgres redis
docker compose --project-name movy-cycle03 --env-file infrastructure/.env.local -f infrastructure/compose.yaml ps
```

Confira [infrastructure/README.md](infrastructure/README.md) antes de operar os serviços. Os volumes persistem dados locais; não use comandos que removam volumes.

## Comandos da API

```powershell
pnpm --filter @movy/api dev
pnpm --filter @movy/api migration:run
pnpm --filter @movy/api typecheck
pnpm --filter @movy/api lint
pnpm --filter @movy/api test
pnpm --filter @movy/api test:integration
```

`pnpm test` executa testes unitários e HTTP sem serviços externos. `test:integration` exige serviços reais em loopback, banco chamado exatamente `movy_test` e Redis DB 0; o preflight falha se a configuração faltar ou apontar para outro destino. O workflow `.github/workflows/ci.yml` configura serviços efêmeros PostgreSQL/PostGIS e Redis.

A API publica liveness em `/api/v1/health/live`, readiness em `/api/v1/health/ready` e Swagger em `/api/docs` fora de produção por padrão. Em produção, a documentação fica desabilitada salvo ativação explícita por `SWAGGER_ENABLED=true`. A readiness exige PostgreSQL e Redis disponíveis.

## Documentação

- [Arquitetura](docs/architecture.md)
- [Modelo de dados](docs/data-model.md)
- [Segurança e LGPD](docs/security.md)
- [Ambiente de desenvolvimento](docs/development-environment.md)
- [Decisões técnicas](docs/DECISIONS.md)
- [Auditoria técnica Ciclo 04](docs/audit-cycle04.md)
- [Revisão final Ciclo 05](docs/audit-cycle05.md)
- [Status](docs/PROJECT_STATUS.md)
- [Roadmap](docs/ROADMAP.md)

A Fase 2 não começa automaticamente; depende do aceite da Fase 1 e de aprovação explícita.
