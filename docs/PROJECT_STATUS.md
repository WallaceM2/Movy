# Status do projeto

**Atualizado em:** 2026-11-26 | **Fase:** 1 — Fundação do Backend | **Situação:** **PARCIAL** — alterações locais implementadas e validadas; revisão do proprietário e CI remoto continuam pendentes.

## Implementação

- **CONCLUÍDO:** os dez workspaces, manifests, lockfile e workflow inicial de CI estão definidos; os apps mobile e web permanecem sem telas ou funcionalidades simuladas.
- **CONCLUÍDO:** API modular NestJS com validação fail-fast de ambiente, tratamento de exceções, logs estruturados com redação, health checks, versionamento URI, OpenAPI e limites de entrada.
- **CONCLUÍDO:** PostgreSQL/PostGIS com TypeORM, migrations transacionais e versionadas, relacionamentos, constraints e índices.
- **CONCLUÍDO:** autenticação Argon2id, access JWT curto, refresh opaco rotativo por hash, sessões revogáveis, rate limit Redis e RBAC.
- **CONCLUÍDO:** auditoria append-only e outbox transacional com leases, idempotência, retry limitado, dead-letter e reconciliação.
- **CONCLUÍDO:** base do ledger de partidas dobradas com quantias inteiras, moeda, idempotência, reversão referenciada, balanceamento e imutabilidade. Não há posting service nem movimentações reais.
- **CONCLUÍDO — Ciclo 07:** `NODE_ENV` explícito na API e CLI; produção requer TLS no PostgreSQL/Redis e senha Redis de pelo menos 32 caracteres. Swagger é proibido em produção; CORS de produção é HTTPS-only. HTTP local é restrito a loopback.
- **CONCLUÍDO — Ciclo 07:** guard RBAC e limites atuais documentados; rotas sem metadados de permissão são permitidas pelo guard, então novos endpoints de domínio devem declarar autenticação, permissão e autorização por recurso antes de serem adicionados.
- **CONCLUÍDO — Ciclo 07:** documentação pública revisada para remover estado operacional desnecessário e alinhar as políticas atuais.

## Validação do Ciclo 07

- **CONCLUÍDO:** instalação `pnpm install --frozen-lockfile --offline --ignore-scripts` passou.
- **CONCLUÍDO:** build, lint, typecheck, verificação da estrutura dos dez workspaces e testes unitários/HTTP passaram; Jest executou 16 suítes e 50 testes.
- **CONCLUÍDO:** testes reais com PostgreSQL 18/PostGIS 3.7 e Redis 8.2 passaram; 6 suítes e 28 testes.
- **CONCLUÍDO:** migrations em `movy_dev` e `movy_test` sem pendências; os testes executaram e validaram migrations, PostGIS, integridade e rollback transacional.
- **CONCLUÍDO:** Compose reportou PostgreSQL e Redis saudáveis; testes reais cobriram startup Nest, health/readiness, autenticação, autorização, filas, outbox e ledger.
- **CONCLUÍDO:** `pnpm audit --prod` e `pnpm audit` não encontraram vulnerabilidades conhecidas.
- **CONCLUÍDO:** contagem da fila compartilhada conferida somente por leitura antes e depois da suíte; permaneceu igual. Nenhum job compartilhado foi lido por payload, reprocessado, removido ou alterado.
- **CONCLUÍDO:** chaves sintéticas de autenticação foram geradas apenas no processo de validação. Nenhum novo arquivo de ambiente foi criado; valores locais existentes não foram exibidos nem rastreados.
- **PENDENTE:** CI ainda não executou no GitHub. O workflow foi atualizado localmente; sem push não existe resultado remoto.

## GitHub e publicação

- **CONCLUÍDO:** os seis commits originais do Ciclo 05 permanecem intactos na branch `main`; as alterações do Ciclo 07 foram organizadas em commits locais adicionais.
- **CONCLUÍDO:** os relatórios operacionais locais foram preservados fora dos commits.
- **PENDENTE:** revisão/aprovação do proprietário e execução do CI remoto após autorização separada para push. Não houve push, deploy, mudança de visibilidade ou publicação neste ciclo.

## Pendências para produção e fases futuras

- **PENDENTE:** backups/PITR, restauração testada, RPO/RTO, alertas, recuperação supervisionada de dead-letter, secret manager, rotação de chaves e papéis separados para runtime/migrator do banco.
- **PENDENTE:** decisões de retenção, base legal e anonimização LGPD, inclusive referência do criador no ledger antes de posting.
- **PENDENTE:** política de provisionamento administrativo, MFA e recuperação de conta.
- **FORA DO ESCOPO:** viagens, pagamentos, provedores externos e clientes mobile/web funcionais.
- **PENDENTE:** aprovação da Fase 1. A Fase 2 não foi iniciada.

## Próximo passo

Revisar os commits locais e este status. Depois da aprovação do proprietário, autorizar separadamente o push para que o workflow seja executado no GitHub. Não avançar para a Fase 2 antes do aceite da Fase 1.
