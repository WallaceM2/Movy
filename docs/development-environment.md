# Ambiente de desenvolvimento

**Verificado em:** 2026-11-26
**Workspace:** Windows x64
**Escopo:** dependências locais do projeto e infraestrutura MOVY, sem instalação global ou alteração avançada/permanente do Windows.

## Ferramentas observadas

| Ferramenta | Estado observado |
| --- | --- |
| Sistema operacional | Windows x64; versão/build detalhada vem do inventário anterior da Fase 0 e não foi reconsultada neste ciclo. |
| Node.js / npm | Node.js 24.21.0; npm 11.19.0. |
| pnpm / Turborepo | pnpm 11.25.0; Turbo 2.11.13 local no monorepo. |
| TypeScript / Git | TypeScript 5.9.3; Git 2.56.0.windows.2. Branch `main` contém seis commits locais do Ciclo 05; `origin/main` permanece no SHA base. Nenhum push foi feito. |
| Docker | Desktop 4.100.1.247138; CLI/Engine 29.9.3; Compose 5.7.1. Engine Linux operacional. |
| WSL | 3.0.5.0; kernel 6.18.58.1-1; backend Docker em execução. |
| PostgreSQL/PostGIS | PostgreSQL 18.7, PostGIS 3.7.0 no container MOVY. |
| Redis | 8.2.11 no container MOVY, AOF ativo. |
| Java | Temurin 25.0.4; React Native recomenda JDK 17 para compatibilidade do ambiente mobile. Não alterado. |
| Android Studio/SDK | Instalados; inventário anterior não encontrou cmdline-tools nem `ANDROID_HOME`/`ANDROID_SDK_ROOT`. |
| Xcode | Não disponível no host Windows; build iOS local exige macOS/Xcode ou serviço remoto. |
| Maestro | CLI não localizado; apps ainda sem fluxos de produto nesta fase. |

O Docker Desktop está aberto. O Engine foi acessível por execução autorizada de leitura; verificações não elevadas podem receber negação do pipe Docker neste ambiente isolado. Não houve alteração avançada do Windows.

## Dependências locais instaladas

- NestJS 12.6.0, `@nestjs/config` 12.1.1, Swagger 12.1.2, `@nestjs/typeorm` 12.0.3, `@nestjs/bullmq` 12.0.2, `@nestjs/jwt` 12.0.5.
- TypeORM 1.1.3, `pg` 8.16.3, BullMQ 6.7.10, ioredis 5.8.2 e Argon2 0.45.2.
- Joi 18.3.2, Pino 10.1.1, `nestjs-pino` 5.3.2 e Helmet 8.1.0.
- Jest 30.5.2, ts-jest 29.4.15, Supertest 7.3.2, ESLint 10.15.0 e TypeScript ESLint 8.74.0.
- PostgreSQL/PostGIS e Redis rodam em containers MOVY; dependências de apps mobile/admin/website ainda não foram instaladas.

## Compatibilidade fixada

- Node 24.21.0 atende o runtime NestJS 12 e supera Node 24.9 exigido pela execução Jest ESM utilizada.
- TypeScript 5.9.3 satisfaz peers do Nest Swagger 12 e TypeScript ESLint 8.74. TypeScript 7 não foi escolhido por estar fora dos peers declarados.
- NestJS 12.6.0 foi selecionado conforme a política pnpm de maturação mínima de release de 24h; `strictPeerDependencies` segue habilitado.
- Em produção, `DATABASE_SSL=true` e `REDIS_TLS=true` são obrigatórios; origens CORS devem ser URLs HTTP(S) explícitas sem wildcard.
- Jest usa ESM e `--experimental-vm-modules`. O script `dev` compila em watch com `tsc` e inicia o Node sobre `dist/main.js`, preservando metadados dos decorators Nest que a transpiração `tsx` não emitia.
- `.pnpm-store` local e layout `nodeLinker: hoisted` evitam symlinks fora do workspace no Windows sandboxed.
- Scripts de instalação foram aprovados somente para Argon2 e esbuild; configuração global do pnpm não foi alterada.

## Validações reais realizadas

- Ciclo 05: `pnpm install --frozen-lockfile --offline --ignore-scripts`, build, lint, typecheck, 16 suítes / 48 testes unitários e HTTP, verificação dos dez workspaces e `pnpm audit` passaram.
- Integração real: 6 suítes / 28 testes passaram contra PostgreSQL 18/PostGIS 3.7 e Redis 8.2. Cobrem migrations, PostGIS, constraints, auth/refresh/revogação, RBAC, auditoria, rate limit, outbox/reconciliação, BullMQ, concorrência e ledger.
- `migration:show` no banco isolado `movy_test` confirmou que não há migrations pendentes. A migration forward-only de reconciliação foi testada sem executar SQL de downgrade.
- Cobertura Jest observada: 65,17% statements, 53,81% branches, 54,83% funções e 66,11% linhas; não há meta de cobertura percentual aprovada para a fundação.
- A aplicação Nest em `NODE_ENV=test` não inicia scheduler/worker de background; as contagens dos namespaces `bull` e `movy-test` são comparadas por comandos Redis de leitura antes/depois do ciclo.
- Duas migrations aplicadas em `movy_dev` e `movy_test`; nenhuma pendente. Persistência após reinício havia sido conferida no ciclo anterior.
- API compilada iniciou em modo de produção local; liveness/readiness responderam HTTP 200. Em dev, Swagger respondeu HTTP 200. CORS, rejeição de origem, limite de corpo e não eco de senha foram verificados.
- Docker health checks, conexão PostgreSQL, `postgis_lib_version()`, `pg_isready` e Redis PONG foram aprovados após reinício.
- Estrutura dos dez workspaces, instalação congelada, `git diff --check` e auditoria completa `pnpm audit` passaram. Varredura de alta confiança não encontrou segredos no workspace nem no histórico acessível; nenhum `.env` está rastreado. Gitleaks não está instalado.

## GitHub

- Repositório oficial `https://github.com/WallaceM2/Movy.git`; `main` tem commits locais acima do base conhecido e `origin/main` continua no SHA base; visibilidade pública confirmada por leitura e decisão do proprietário.
- Workflow usa ações fixadas por commit SHA e permissões mínimas; CI ainda não foi executado remotamente porque não houve push. Nenhum resultado é atribuído ao GitHub Actions.

## Limitações e artefatos locais

- O host tem PostgreSQL local em 5432. Compose MOVY publica apenas em `127.0.0.1:55432` e Redis em `127.0.0.1:56379`.
- Containers e volumes `movy-cycle03` foram mantidos em execução para revisão. A fila BullMQ `domain-events` preserva 13 jobs failed: oito sem payload/linha correspondente e cinco eventos sintéticos dead-lettered. Não foram removidos ou repetidos.
- Não adicionar Android cmdline-tools, instalar JDK 17, definir variáveis persistentes nem alterar PATH sem autorização adicional.
- Backup operacional, PITR, região, RPO/RTO, SLO e rotação de chaves pertencem à preparação de produção e ainda requerem decisão.

## Referências oficiais

- [Node.js release schedule](https://nodejs.org/en/about/previous-releases)
- [NestJS version compatibility](https://docs.nestjs.com/faq/versions)
- [TypeORM migrations](https://typeorm.io/docs/migrations/setup/)
- [BullMQ NestJS](https://docs.bullmq.io/guide/nestjs/)
- [pnpm workspace settings](https://pnpm.io/settings)
