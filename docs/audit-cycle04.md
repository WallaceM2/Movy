# Auditoria técnica — Ciclo 04

**Data:** 2026-11-26
**Escopo:** alterações locais da Fase 1, testes e serviços MOVY de desenvolvimento/teste.
**Resultado:** Fase 1 permanece **PARCIAL**. Não houve staging, commit, push, publicação, limpeza de dados ou alteração do repositório remoto.

## Preservação e inventário

Antes da revisão, o repositório estava em `main`, no commit `0ab127ed7eefca176f38f3f51e58c106d114ba1f`, com upstream `origin/main` no mesmo commit. O remoto continuou nesse SHA após a auditoria. Havia **95 caminhos**: **16 modificados rastreados + 79 não rastreados**; nenhum arquivo adicionado ao índice, removido, renomeado, copiado ou em conflito. O diff rastreado naquele ponto tinha 528 inserções e 366 remoções em 16 arquivos. Os caminhos foram preservados e continuam sem commit.

Após a auditoria inicial, há **97 caminhos**: os 95 anteriores continuam presentes, além deste relatório e da migration aditiva de reconciliação; são 16 modificados rastreados + 81 não rastreados, nenhum staged/deleted/renamed. O diff rastreado atual tem 554 inserções e 366 remoções em 16 arquivos. `git diff --check` passou; o Git apenas avisou sobre normalização CRLF/LF nos arquivos já modificados.

### 16 caminhos rastreados revisados

| Caminho | Finalidade e avaliação |
| --- | --- |
| `.npmrc` | Política local do pnpm, linker e scripts nativos permitidos; coerente com o ambiente Windows. |
| `README.md` | Entrada do projeto, comandos, estrutura e status; atualizado ao fim da validação. |
| `docs/DECISIONS.md` | ADRs, compatibilidade e versões; decisões locais preservadas e este ciclo registrado. |
| `docs/PROJECT_STATUS.md` | Evidências e critérios da Fase 1; atualizado para os resultados observados. |
| `docs/ROADMAP.md` | Fases e dependências; atualizado sem iniciar a Fase 2. |
| `docs/architecture.md` | Fronteiras, comunicação, banco, filas e segurança; consistente com a API modular e limites desta fase. |
| `docs/data-model.md` | Entidades, integridade e ledger; atualizado para metadados e índices efetivos. |
| `docs/development-environment.md` | Ferramentas, testes e limitações do host; atualizado com as verificações deste ciclo. |
| `docs/security.md` | Controles OWASP/LGPD, autenticação, logs, segredos e backup; atualizado com o tratamento de erros/logs. |
| `infrastructure/README.md` | Operação local Docker, portas, volumes e limitações; jobs existentes documentados sem IDs/payloads. |
| `infrastructure/database/README.md` | Migrations e banco local; corrigida a afirmação antiga de que nenhuma migration havia sido aplicada. |
| `package.json` | Scripts e versões do workspace raiz; lockfile presente e coerente com comandos observados. |
| `pnpm-workspace.yaml` | Declara os dez workspaces e settings de instalação; verificação estrutural aprovada. |
| `scripts/check-structure.mjs` | Valida os dez caminhos-base; resultado aprovado. |
| `services/api/package.json` | Dependências e comandos Nest/Jest/migrations; versões fixadas e scripts usados na validação. |
| `turbo.json` | Pipeline de tarefas e cache; compatível com scripts declarados. |

### 79 caminhos não rastreados revisados

Os arquivos abaixo já existiam antes do Ciclo 04. São listados individualmente para manter o inventário verificável; não foram descartados.

**Raiz, CI e documentação de infraestrutura (5):** `.env.example`; `.github/workflows/ci.yml`; `docs/docker-diagnosis-cycle02.md`; `docs/docker-diagnosis-cycle03.md`; `pnpm-lock.yaml`.

**Configuração da API e scripts (5):** `services/api/eslint.config.mjs`; `services/api/jest.config.cjs`; `services/api/jest.integration.config.cjs`; `services/api/scripts/dev.mjs`; `services/api/scripts/require-integration-env.mjs`.

**Aplicação e auditoria (3):** `services/api/src/app.module.ts`; `services/api/src/audit/audit.module.ts`; `services/api/src/audit/audit.service.ts`.

**Autenticação e autorização (13):** `services/api/src/auth/auth.controller.ts`; `services/api/src/auth/auth.module.ts`; `services/api/src/auth/auth.service.ts`; `services/api/src/auth/auth.types.ts`; `services/api/src/auth/dto/login.dto.ts`; `services/api/src/auth/dto/refresh.dto.ts`; `services/api/src/auth/jwt-auth.guard.ts`; `services/api/src/auth/login-rate-limiter.service.spec.ts`; `services/api/src/auth/login-rate-limiter.service.ts`; `services/api/src/auth/password-hasher.service.spec.ts`; `services/api/src/auth/password-hasher.service.ts`; `services/api/src/auth/permissions.decorator.ts`; `services/api/src/auth/permissions.guard.ts`.

**Ambiente/configuração (4):** `services/api/src/config/environment-file.spec.ts`; `services/api/src/config/environment-file.ts`; `services/api/src/config/environment.spec.ts`; `services/api/src/config/environment.ts`.

**HTTP, Redis e contexto (6):** `services/api/src/core/configure-http.spec.ts`; `services/api/src/core/configure-http.ts`; `services/api/src/core/http-exception.filter.spec.ts`; `services/api/src/core/http-exception.filter.ts`; `services/api/src/core/redis.module.ts`; `services/api/src/core/request-context.ts`.

**Banco, entidades e migrations (9):** `services/api/src/database/data-source.ts`; `services/api/src/database/database-environment.spec.ts`; `services/api/src/database/database-environment.ts`; `services/api/src/database/database.constants.ts`; `services/api/src/database/database.module.ts`; `services/api/src/database/entities.ts`; `services/api/src/database/migrations/1795564800000-InitialPlatformFoundation.ts`; `services/api/src/database/migrations/run.ts`; `services/api/src/database/migrations/show.ts`.

**Health (4):** `services/api/src/health/health.controller.ts`; `services/api/src/health/health.module.ts`; `services/api/src/health/health.service.spec.ts`; `services/api/src/health/health.service.ts`.

**Ledger (3):** `services/api/src/ledger/ledger-integrity.service.spec.ts`; `services/api/src/ledger/ledger-integrity.service.ts`; `services/api/src/ledger/ledger.module.ts`.

**Bootstrap (1):** `services/api/src/main.ts`.

**Outbox (7):** `services/api/src/outbox/outbox-consumer.service.ts`; `services/api/src/outbox/outbox-relay.service.spec.ts`; `services/api/src/outbox/outbox-relay.service.ts`; `services/api/src/outbox/outbox.module.ts`; `services/api/src/outbox/outbox.service.spec.ts`; `services/api/src/outbox/outbox.service.ts`; `services/api/src/outbox/outbox.types.ts`.

**Filas e jobs (8):** `services/api/src/queues/idempotency.service.spec.ts`; `services/api/src/queues/idempotency.service.ts`; `services/api/src/queues/queue.constants.ts`; `services/api/src/queues/queues.module.ts`; `services/api/src/queues/session-expiry.processor.spec.ts`; `services/api/src/queues/session-expiry.processor.ts`; `services/api/src/queues/session-expiry.scheduler.spec.ts`; `services/api/src/queues/session-expiry.scheduler.ts`.

**Integração/e2e (8):** `services/api/test/app.integration.spec.ts`; `services/api/test/auth-authorization.http.spec.ts`; `services/api/test/auth.service.integration.spec.ts`; `services/api/test/database.integration.spec.ts`; `services/api/test/health.e2e.spec.ts`; `services/api/test/outbox.integration.spec.ts`; `services/api/test/queues.integration.spec.ts`; `services/api/test/redis-resilience.integration.spec.ts`.

**TypeScript (3):** `services/api/tsconfig.build.json`; `services/api/tsconfig.json`; `services/api/tsconfig.test.json`.

### Disposição por arquivo/família

Cada caminho listado acima pertence a uma única linha desta avaliação. Nenhum arquivo anterior foi marcado para remoção; as correções locais ficaram dentro dos arquivos da Fase 1.

| Arquivos | Finalidade/necessidade e coerência | Duplicidade, risco e evidência de teste/documentação |
| --- | --- | --- |
| `.env.example`, `.github/workflows/ci.yml`, `pnpm-lock.yaml` | Template, pipeline e resolução de dependências são necessários para uso reproduzível; sem valores reais no template. | Sem duplicação. Workflow mínimo e lockfile congelado passaram; Actions revisadas por SHA. |
| `docs/docker-diagnosis-cycle02.md`, `docs/docker-diagnosis-cycle03.md` | Relatórios locais de diagnóstico/recuperação de Docker e WSL. | Permanecem locais e fora dos commits públicos por conterem detalhes específicos do host e estado operacional; não foram alterados nem apagados. |
| `services/api/eslint.config.mjs`, `services/api/jest.config.cjs`, `services/api/jest.integration.config.cjs` | Ferramentas de lint, unit/HTTP e integração real, separadas para não substituir dependências reais por mocks na suíte de integração. | Comandos `pnpm lint`, `pnpm test`, `pnpm test:integration` passaram; sem execução de testes focados/pulados. |
| `services/api/scripts/dev.mjs`, `services/api/scripts/require-integration-env.mjs` | Watch de compilação/dev e preflight que restringe testes a PostgreSQL loopback `movy_test` e Redis loopback DB 0. | Watch inspecionado: trata SIGINT/SIGTERM e encerra filhos; preflight falha fechado. API real e integração passaram; nenhuma configuração global foi alterada. |
| `services/api/src/app.module.ts`, `services/api/src/main.ts` | Composição Nest, configuração do middleware, bootstrap HTTP, limite de corpo e shutdown hooks. | Sem telas/funcionalidades fictícias. Teste de aplicação real valida startup, health, Swagger, CORS e isolamento das filas. |
| `services/api/src/audit/audit.module.ts`, `services/api/src/audit/audit.service.ts` | Escrita de auditoria transacional com ator e contexto. | Separado de módulos de identidade; testes reais verificam trigger append-only e efeitos de sessão. |
| `services/api/src/auth/auth.controller.ts`, `auth.module.ts`, `auth.service.ts`, `auth.types.ts` | Contratos e implementação de login, refresh, logout, sessão e leitura da identidade atual. | Sem cadastro público ou provedor externo; testes unitários/HTTP/PostgreSQL exercitam rotação, concorrência, revogação e isolamento. |
| `services/api/src/auth/dto/login.dto.ts`, `auth/dto/refresh.dto.ts` | Allow-list e validação dos corpos de autenticação. | Validação global rejeita campos não declarados; teste HTTP e configuração da API passaram. |
| `services/api/src/auth/jwt-auth.guard.ts`, `permissions.decorator.ts`, `permissions.guard.ts` | Validar sessão ativa e permissões por RBAC nos endpoints protegidos. | Sem bypass de UI; integração verifica acesso permitido/negado entre usuários sintéticos. Autorização por recurso futuro permanece por implementar junto ao domínio correspondente. |
| `services/api/src/auth/login-rate-limiter.service.ts`, `login-rate-limiter.service.spec.ts` | Limite distribuído por Redis com chaves HMAC. | Teste de unidade e teste real contra Redis exercitam limite e comportamento; nenhuma identidade real usada. |
| `services/api/src/auth/password-hasher.service.ts`, `password-hasher.service.spec.ts` | Hash de senha com Argon2id e comparação. | Testes validam hash/compare; senhas das fixtures são sintéticas/geradas. |
| `services/api/src/config/environment-file.ts`, `environment-file.spec.ts`, `environment.ts`, `environment.spec.ts` | Caminho e validação fail-fast das variáveis. | Testes cobrem validação; erros não ecoam valores; config permanece sem segredos no repositório. |
| `services/api/src/core/configure-http.ts`, `configure-http.spec.ts`, `http-exception.filter.ts`, `http-exception.filter.spec.ts`, `redis.module.ts`, `request-context.ts` | Helmet, CORS, prefixo/versionamento, OpenAPI, tratamento de exceções, ciclo do Redis e request ID. | Testes HTTP/filtro cobrem respostas e erros; o Ciclo 04 adicionou teste de não exposição de SQL/PII. Sem código duplicado identificado. |
| `services/api/src/database/data-source.ts`, `database-environment.ts`, `database-environment.spec.ts`, `database.constants.ts`, `database.module.ts`, `entities.ts`, `migrations/1795564800000-InitialPlatformFoundation.ts`, `migrations/run.ts`, `migrations/show.ts` | Persistência PostgreSQL/PostGIS, metadados, migration versionada e comandos de migração. | `synchronize:false`; migration e metadados testados contra banco real; um índice de usuário e um índice de auditoria declarados com formato incorreto foram removidos, campos ausentes mapeados. SQL é fonte de verdade. |
| `services/api/src/health/health.controller.ts`, `health.module.ts`, `health.service.ts`, `health.service.spec.ts` | Liveness e readiness sem expor detalhes de falha. | Teste unitário e aplicação real conectada a PostgreSQL/Redis passaram. |
| `services/api/src/ledger/ledger-integrity.service.ts`, `.spec.ts`, `ledger.module.ts` | Tipos e validação estrutural de lançamento de partidas dobradas. | Sem posting ou regra comercial; teste de unidade e testes reais do trigger cobrem moeda, débito/crédito, reversão, rollback, concorrência e imutabilidade. |
| `services/api/src/outbox/outbox.service.ts`, `.spec.ts`, `outbox.types.ts`, `outbox.module.ts`, `outbox-consumer.service.ts`, `outbox-relay.service.ts`, `.spec.ts` | Outbox transacional, identidade de evento, relay BullMQ, retry, lease, reconciliação de job ausente e consumo idempotente. | Testes unitários e integração real em fila aleatória; shutdown drena o lote até timeout limitado. A reconciliação consulta jobs existentes sem alterá-los e recria apenas o ID ausente. |
| `services/api/src/queues/idempotency.service.ts`, `.spec.ts`, `queue.constants.ts`, `queues.module.ts`, `session-expiry.processor.ts`, `.spec.ts`, `session-expiry.scheduler.ts`, `.spec.ts` | Dedupe de trabalho, fila de expiração de sessão e scheduling. | Idempotência/testes reais exercitados; scheduler/worker não são iniciados no `AppModule` de teste. Worker permanece intencionalmente limitado ao único evento de expiração existente. |
| `services/api/test/app.integration.spec.ts` | Bootstrap completo e verificação de contratos API com serviços reais. | Exercita startup, readiness, Swagger, autenticação, RBAC, refresh/logout e rate limit; snapshots Redis somente de leitura impedem alteração dos 13 jobs preexistentes. |
| `services/api/test/auth-authorization.http.spec.ts`, `auth.service.integration.spec.ts` | HTTP/RBAC e sessões reais de autenticação em PostgreSQL. | Testes de isolamento, rate limit, logout, refresh e recuperação do estado sintético passaram; `afterEach` restaura conta ativa. |
| `services/api/test/database.integration.spec.ts` | Migration, PostGIS, constraints, trigger/ledger, transação e idempotência. | Executado contra `movy_test`; DDL de rollback é isolado em nome aleatório e transação; sem apagar dados de outras bases. |
| `services/api/test/health.e2e.spec.ts`, `outbox.integration.spec.ts`, `queues.integration.spec.ts`, `redis-resilience.integration.spec.ts` | Contratos de readiness, outbox, worker, fila e recuperação/conexão Redis. | Integração real 6/6 suítes; nomes de filas de teste aleatórios e limpeza limitada a essas filas, sem tocar `domain-events`. |
| `services/api/tsconfig.json`, `tsconfig.build.json`, `tsconfig.test.json` | Configurações separadas para compilação, bundle de produção e tipos de testes. | Build/typecheck/test passaram; sem opções ignorando erros. |

**Adição corretiva deste ciclo:** `services/api/src/database/migrations/1795651200000-OutboxQueueReconciliation.ts` versiona `queue_checked_at` e o índice parcial de reconciliação. O evento ainda usa o mesmo ID estável no BullMQ; a migration foi aplicada em `movy_dev` e `movy_test` e a integração real recupera um job ausente em fila aleatória isolada.

## Problemas encontrados e correções

1. **Isolamento de integração — corrigido.** O teste que iniciava o `AppModule` também carregava `QueuesModule`, cujo worker/scheduler consumia o namespace Redis compartilhado e eventos sintéticos de outros testes. Em `NODE_ENV=test`, os módulos de background agora não iniciam; o BullMQ tem prefixo isolado `movy-test`. O teste da aplicação compara listas e conjuntos da fila default e do prefixo de teste com comandos Redis somente de leitura antes/depois do ciclo da API.
2. **Exposição em erros 500/logs — corrigido.** O filtro global não serializa a exceção nem retorna mensagem interna em status 5xx. Logs guardam apenas nome validado e SQLSTATE de formato limitado; caminho, consulta, parâmetros e valores de driver não são registrados. O Pino também redige URL e query da requisição. Testes cobrem mensagem, SQL e dado sintético privado.
3. **Metadados TypeORM divergentes da migration — corrigido.** Removidos dois índices declarados de forma incompatível com os índices SQL reais. Entidades agora declaram `updated_at` de localização, `created_at` de área/role/conta e a tabela `currencies`. Um teste de integração compara as colunas de todas as entidades declaradas às colunas migradas.
4. **Autenticação de teste dependente da ordem — corrigido.** O teste de conta inativa restaura `active` em `afterEach`, inclusive se uma expectativa falhar.
5. **SHA de Action inválido — corrigido.** O workflow usava o SHA do objeto de tag anotada de `pnpm/action-setup`; GitHub Actions exige pin de commit. A tag oficial assinada `v6.1.0` resolve para o commit `ea17c68df8912ef543352723c149a84f56e3d413`, agora fixado. Os commits referenciados de checkout e setup-node foram confirmados por consulta de leitura.
6. **Duas vulnerabilidades moderadas em ferramentas de teste — corrigidas.** A auditoria completa encontrou `glob` afetado até 14.0.1 e `minimatch` anterior a 11.0.1 na árvore transitiva de desenvolvimento do Jest. O workspace agora força `glob` 14.0.2 e `minimatch` 11.0.9; instalação congelada, testes do Jest e auditoria completa passaram depois dos overrides. São riscos de disponibilidade de dependências de desenvolvimento; nenhum pacote de produção foi apontado.
7. **Reconciliação de outbox — corrigida.** A revisão detectou que a confirmação PostgreSQL de `enqueued_at` podia sobreviver à perda posterior do job Redis, deixando o evento sem entrega. Uma migration aditiva registra `queue_checked_at` e indexa eventos enfileirados ainda não concluídos. A cada cinco minutos, o relay verifica o ID estável e somente re-enfileira se o job não existir; job terminalmente failed vira dead-letter PostgreSQL, sem alterar/remover o job Redis. Testes unitários cobrem ausente/presente/failed e o teste real recupera job ausente em fila de teste isolada.
8. **Configuração de produção e reversão de migration — corrigidas.** A validação antes permitia `DATABASE_SSL=false` e `REDIS_TLS=false` em produção, e aceitava wildcard CORS; agora exige TLS e origens HTTP(S) específicas sem caminhos/duplicatas. A migration de reconciliação também passou a recusar downgrade destrutivo, conforme política forward-only. Testes de configuração e integração cobrem essas garantias.

## Revisão de segurança e arquitetura

- API permanece monólito modular; clientes não acessam o banco. Configuração fail-fast, DTO allow-list, limite HTTP, CORS, versão URI, Helmet, Swagger condicionado, saúde/readiness e transações foram revisados.
- Senhas usam Argon2id; refresh opaco é persistido como hash e rotacionado; sessões são revogáveis; login tem limite Redis e guards consultam permissões no banco. Nenhum fluxo de cadastro público, MFA, viagens ou pagamentos foi criado.
- Queries dinâmicas inspecionadas usam parâmetros; migration SQL de schema usa nomes estáticos. Ledger mantém moeda referenciada, quantias inteiras, balanceamento no banco, idempotência, reversão e imutabilidade de transação publicada.
- Auditoria tem ator/contexto e trigger append-only. `actor_user_id` sem FK é uma escolha para preservar a trilha. A FK/anulação de `ledger_transactions.created_by_user_id` permanece decisão de política de retenção/anonimização antes de qualquer posting; não foi inventada nesta fase.
- `.env` local de desenvolvimento não existe no diretório raiz; `infrastructure/.env.local` é ignorado. Templates são placeholders. Nenhum valor foi copiado para o relatório.
- A varredura estática não encontrou token GitHub, chave de nuvem, chave privada PEM ou JWT literal. A busca genérica encontrou somente a credencial local ignorada e padrões dinâmicos/sintéticos de teste; não há `.env` rastreado. `gitleaks` não está instalado, então a verificação foi local e baseada em padrões de alta confiança.
- O workflow usa `contents: read`, serviços efêmeros, lockfile congelado e nenhum segredo configurado. Sua execução remota ainda não ocorreu.
- Não foram encontrados testes `.skip`/`.only` na suíte revisada. Aplicativos mobile/admin/site seguem esqueletos sem telas fictícias.

## Jobs failed: investigação somente de leitura

Fila `domain-events`, ambiente de desenvolvimento, **13 jobs** preservados. A inspeção usou leitura BullMQ/PostgreSQL; nenhum job foi processado, repetido, removido ou alterado.

- **8 jobs antigos:** payload vazio, ID automático numérico e sem linha de outbox correspondente; falha observável por falta de `eventId`/ID estável correspondente. A origem e a execução que os criaram não podem ser determinadas com os dados disponíveis. Payload vazio não atende ao contrato do consumidor atual.
- **5 jobs posteriores:** formato válido de referência de evento, com linhas correspondentes de outbox para eventos sintéticos `test.outbox.created.v1`; as linhas já estavam dead-lettered porque o worker de produção da Fase 1 aceita apenas `auth.sessions.expire.v1`. A causa provável foi o teste de aplicação carregando worker de background contra banco/fila compartilhados; o isolamento corrigido impede repetição desse cenário.
- Os jobs foram criados entre 2026-11-26 15:03Z e 15:41Z e falharam poucos milissegundos depois de cada criação. Os cinco eventos com linhas correspondentes são sintéticos de teste; a proveniência dos oito sem linha correspondente não é demonstrável e permanece pendente.
- Retenção atual é limitada por quantidade (500 falhas globais; até 1.000 por job do relay), sem limite por idade/alerta operacional. O conjunto de 13 permanece abaixo desses limites e não foi purgado. Definir alerta, retenção por tempo e recuperação manual supervisionada antes de produção.

## Limitações e pendências

- **Repositório público:** o proprietário confirmou que a visibilidade pública é intencional. Os commits deste ciclo são locais; push permanece fora da autorização e exige autorização própria. Relatórios com detalhes do host ficam fora dos commits públicos.
- **P2 — controles de produção:** backup/PITR/restore, RPO/RTO, alertas de dead-letter, chaves/secret manager, papéis de banco runtime/migrator e retenção LGPD ainda não foram configurados.
- **P2 — histórico financeiro:** decidir política de referência/anonimização para `created_by_user_id` antes de implementar posting. Não há postings, contas reais, saldos ou pagamentos nesta fase.
- **P3 — cobertura fora do escopo:** Maestro/Playwright, clientes mobile/web funcionais, MFA, recuperação e cadastro são de fases posteriores ou dependem de decisão própria.
- **CI remoto — pendente:** nenhuma execução GitHub pode ser afirmada sem commit/push. Este ciclo não autoriza essas operações.
- **P3 — cobertura mensurada:** Jest unitário com `--coverage` passou; cobertura observada foi 64,78% statements e 52,65% branches. A suíte de integração roda em configuração separada sem instrumentação; não há meta de cobertura aprovada nesta fase.
- **P3 — dependência transitiva depreciada:** a instalação informou `node-abort-controller@3.1.1`, usado por BullMQ 6.7.10. A auditoria não apontou vulnerabilidade; acompanhar atualização upstream em próxima revisão compatível.

## Resultados observados nesta revisão

- `pnpm install --frozen-lockfile --offline --ignore-scripts`: passou; lockfile consistente.
- `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:structure` e `pnpm audit`: passaram após os overrides. Turbo encontrou os dez workspaces, mas apenas `@movy/api` declara tarefas de build/lint/typecheck/test nesta fase; as outras fundações não contêm funcionalidades.
- API: 16 suítes e 45 testes unitários/HTTP passaram. Integração real: 6 suítes e 27 testes passaram com PostgreSQL 18/PostGIS 3.7 e Redis 8.2. A auditoria completa final reportou nenhuma vulnerabilidade conhecida.
- Jest unitário com `--coverage`: 16 suítes e 45 testes passaram; cobertura final de 64,78% statements e 52,65% branches. Integrações usam configuração separada sem instrumentação e não há meta percentual aprovada nesta fase.
- A instalação informou um subdependency depreciado, `node-abort-controller@3.1.1`, dependência transitiva do BullMQ 6.7.10. Não apareceu como vulnerabilidade; acompanhar atualização upstream.
- `pnpm audit` antes da correção encontrou advisories [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) para `glob` e [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) para `minimatch`; depois da correção, `No known vulnerabilities found`.
- Docker Desktop permaneceu aberto; serviços `movy-cycle03-postgres-1` e `movy-cycle03-redis-1` estavam `healthy`. PostgreSQL 18/PostGIS 3.7 e Redis 8.2 não foram reiniciados ou removidos.
- Git permaneceu na branch e commit base; não houve staging, commit, push, merge, rebase, reset, stash, alteração de visibilidade ou publicação.

## Matriz dos critérios da Fase 1

| Critério | Estado | Evidência/limite |
| --- | --- | --- |
| API inicia, responde health e OpenAPI | CONCLUÍDO | API real iniciou na suíte de integração; liveness, readiness, Swagger e CORS tiveram verificações locais. |
| PostgreSQL/PostGIS e migrations | CONCLUÍDO | PostgreSQL 18.7/PostGIS 3.7; `movy_dev`/`movy_test` sem migration pendente; rollback sintético e metadados testados. |
| Redis e filas | CONCLUÍDO | Redis 8.2 saudável; BullMQ/outbox testados em fila isolada; namespace compartilhado não mudou no teste do AppModule. |
| Reconciliação de outbox após perda de job | CONCLUÍDO | Migration aditiva, índice parcial, verificação de cinco minutos e teste real de recriação por ID estável. |
| Autenticação, refresh, revogação e autorização | CONCLUÍDO | Testes HTTP e PostgreSQL reais, mais unitários de hashing/rate limit. |
| Auditoria append-only | CONCLUÍDO | Trigger real rejeitou UPDATE/DELETE; operação transacional exercitada. |
| Integridade do ledger | CONCLUÍDO | Balanço, moeda, imutabilidade, reversão, rollback e concorrência testados sem movimentação de negócio. |
| Build, lint, typecheck, testes e estrutura | CONCLUÍDO | Todos os comandos locais finais passaram; os outros nove workspaces continuam esqueleto. |
| Dependências e segredos locais | CONCLUÍDO | Auditoria total sem vulnerabilidades conhecidas; varredura local sem tokens/chaves de alta confiança rastreados. |
| Pipeline configurado no repositório local | CONCLUÍDO | Workflow revisado, Actions por SHA e `contents: read`; correção de pin incluída localmente. |
| CI executado no GitHub | PENDENTE | Exige commit/push, que não foram autorizados; nada foi enviado. |
| Fase 1 como um todo | PARCIAL | Validação local concluída; revisão do proprietário e execução remota de CI ainda pendentes. |
