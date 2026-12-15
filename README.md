# MOVY

Monorepo de uma plataforma comercial de mobilidade urbana, com lançamento inicial planejado para Caruaru, Pernambuco.

## Estado do projeto

A Fase 0 foi concluída. A Fase 1 — Fundação do Backend tem API NestJS, autenticação e RBAC, auditoria, outbox, base do ledger e evidências históricas de integração real com PostgreSQL/PostGIS e Redis. O Ciclo 13 classificou a fundação como pronta com ressalvas para decisão formal; a Fase 1 segue **PARCIAL** até essa decisão. CI remoto e validação operacional de produção permanecem pendentes. Não houve push, deploy ou início da Fase 2.

## Estrutura

- `apps/mobile`: fundação Android/iOS com Expo e React Native; sem telas de produto nesta fase.
- `apps/admin` e `apps/website`: fundações Next.js; sem telas fictícias.
- `services/api`: API modular NestJS.
- `packages/`: contratos compartilhados, validação, cliente API, design system, configuração e núcleo financeiro.
- `infrastructure/`: Compose local para PostgreSQL/PostGIS e Redis.
- `docs/`: arquitetura, dados, segurança, ambiente, decisões, status e roadmap.

## Requisitos

- Node.js 24.21.0 e pnpm 11.25.0; versões fixadas no repositório.
- Turborepo 2.11.13, TypeScript 5.9.3 e NestJS 12.6.0.
- PostgreSQL 18 com PostGIS 3.7 e Redis 8.2 para API e testes de integração reais.
- Docker Engine e Docker Compose para infraestrutura local.

## Preparar ambiente

Instale as dependências travadas com `pnpm install --frozen-lockfile`. Se ainda não existirem, configure `.env` e `infrastructure/.env.local` a partir dos respectivos templates; não sobrescreva arquivos preenchidos e mantenha-os fora do Git. Consulte [ambiente de desenvolvimento](docs/development-environment.md) e [infraestrutura](infrastructure/README.md) para comandos e precauções com volumes persistentes.

## Comandos da API

```powershell
pnpm --filter @movy/api dev
pnpm --filter @movy/api migration:show
pnpm --filter @movy/api migration:run
pnpm --filter @movy/api lint
pnpm --filter @movy/api typecheck
pnpm --filter @movy/api build
pnpm --filter @movy/api test
pnpm --filter @movy/api test:integration
pnpm audit
```

`NODE_ENV` deve ser informado como `development`, `test` ou `production`; não existe fallback implícito. Produção exige TLS para PostgreSQL e Redis, senha Redis com pelo menos 32 caracteres e origens CORS HTTPS explícitas. Swagger é rejeitado/desabilitado em produção. Desenvolvimento/teste aceitam HTTP somente para loopback local.

Os testes unitários/HTTP não precisam dos serviços externos. Integração exige PostgreSQL local no banco `movy_test` e Redis DB 0; o preflight recusa destinos fora desses limites. Os health checks da API são `/api/v1/health/live` e `/api/v1/health/ready`; Swagger `/api/docs` fica disponível apenas fora de produção.

## Documentação

- [Arquitetura](docs/architecture.md)
- [Modelo de dados](docs/data-model.md)
- [Segurança e LGPD](docs/security.md)
- [Ambiente de desenvolvimento](docs/development-environment.md)
- [Decisões técnicas](docs/DECISIONS.md)
- [Auditoria técnica Ciclo 04](docs/audit-cycle04.md)
- [Revisão final Ciclo 05](docs/audit-cycle05.md)
- [Auditoria consolidada da Fase 1 — Ciclo 13](docs/audit-phase1-cycle13.md)
- [Fase 2 — relatório do Ciclo 01](docs/phase2-cycle01.md)
- [Status](docs/PROJECT_STATUS.md)
- [Roadmap](docs/ROADMAP.md)

A Fase 2 depende do aceite da Fase 1 e de aprovação explícita.
