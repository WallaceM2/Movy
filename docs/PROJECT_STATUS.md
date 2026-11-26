# Status do projeto

**Atualizado em:** 2026-11-26
**Fase:** 1 — Fundação do Backend
**Situação:** PARCIAL — implementação, validações locais e commits locais realizados; revisão do proprietário e CI remoto pendentes. A Fase 1 ainda não está declarada concluída.

## Recuperado e verificado

- **CONCLUÍDO:** branch `main` tem seis commits locais do Ciclo 05 (cinco de código/CI e um de documentação) acima do base `0ab127ed7eefca176f38f3f51e58c106d114ba1f`; `origin/main` continua no base. Não houve push, reset, stash ou force-push.
- **CONCLUÍDO:** os dez workspaces, manifests e lockfile foram inspecionados; mudanças anteriores da Fase 1 foram preservadas.
- **CONCLUÍDO:** ambiente Windows x64, Node.js 24.21.0, pnpm 11.25.0, Turbo 2.11.13 e Git 2.56.0.windows.2. Xcode não existe neste host; Android Studio está instalado, com as limitações de SDK registradas no documento do ambiente.
- **CONCLUÍDO:** Docker Desktop 4.100.1.247138, Engine/CLI 29.9.3, Compose 5.7.1 e WSL 3.0.5.0 (kernel 6.18.58.1-1) operacionais.
- **CONCLUÍDO:** autenticação de desenvolvimento apenas local; `infrastructure/.env.local` está ignorado pelo Git. Nenhum segredo foi exibido ou incluído em arquivos rastreados.

## Implementação da Fase 1

- **CONCLUÍDO:** API NestJS modular em TypeScript ESM; validação fail-fast de ambiente, DTOs, logs JSON com redação, filtro global, request ID, limite de corpo, CORS allow-list, versionamento URI, Swagger e health checks.
- **CONCLUÍDO:** TypeORM com `synchronize:false`, migration versionada, PostgreSQL 18/PostGIS 3.7, relacionamentos, restrições e índices geoespaciais.
- **CONCLUÍDO:** senha Argon2id, access JWT curto, refresh opaco rotativo armazenado por hash, revogação/reuso detectado, sessões, rate limiting Redis e RBAC.
- **CONCLUÍDO:** auditoria append-only com ator e contexto transacional; UPDATE/DELETE recusados no banco.
- **CONCLUÍDO:** Redis/BullMQ, outbox transacional com leases, IDs estáveis, retries limitados, dead-letter, dedupe transacional e reconciliação de job ausente a cada cinco minutos.
- **CONCLUÍDO:** estrutura do ledger de partidas dobradas, BIGINT em unidade mínima, moeda, idempotência, reversão referenciada, balanceamento diferível e imutabilidade. Não há posting service, operação de pagamento nem movimento real.
- **CONCLUÍDO:** fundação dos dez workspaces e pipeline GitHub Actions definidos; apps web/mobile não receberam telas fictícias.

## Validação local observada

- **CONCLUÍDO:** `pnpm install --frozen-lockfile --offline --ignore-scripts`, build, lint, typecheck, testes unitários/HTTP (16 suítes, 48 testes), verificação dos dez workspaces e `pnpm audit` passaram nesta revisão.
- **CONCLUÍDO:** testes reais de integração: 6 suítes e 28 testes passaram com PostgreSQL 18/PostGIS 3.7 e Redis 8.2 locais; incluem migrations, isolamento de autenticação e recuperação do job em fila aleatória isolada.
- **CONCLUÍDO:** ciclos anteriores confirmaram migrations em `movy_dev` e `movy_test`; neste ciclo, `migration:show` confirmou `movy_test` sem pendências. Ambas tinham PostGIS 3.7.0 e duas migrations registradas na validação anterior.
- **CONCLUÍDO:** containers MOVY saudáveis após reinício; PostgreSQL aceitou conexão, Redis respondeu PONG e informou 8.2.11. API compilada iniciou e liveness/readiness responderam HTTP 200.
- **CONCLUÍDO:** API de desenvolvimento serviu Swagger em `/api/docs`; preflight CORS permitido recebeu origem configurada e origem não permitida não recebeu `Access-Control-Allow-Origin`; corpo acima de 16 KiB recebeu 413; login sintético inválido não revelou senha.
- **CONCLUÍDO:** `migration:show` no banco isolado `movy_test` não encontrou migrations pendentes. Cobertura Jest observada: 65,17% statements e 53,81% branches; não há meta percentual aprovada.
- **CONCLUÍDO:** `git diff --check` e varredura de alta confiança dos arquivos locais e histórico acessível passaram; nenhum `.env` está rastreado. Gitleaks não está instalado, então nenhuma ferramenta adicional foi instalada.
- **PENDENTE:** pipeline ainda não executou no GitHub porque não houve push. Nenhum teste é atribuído ao CI remoto.
- **NÃO APLICÁVEL:** Playwright e Maestro — não há fluxos/telas de produto implementados nesta fase.

## Infraestrutura e dados preservados

- **CONCLUÍDO:** somente `movy-cycle03-postgres-1` (`postgis/postgis:18-3.7`, porta loopback 55432) e `movy-cycle03-redis-1` (`redis:8.2`, porta loopback 56379) foram iniciados. Ambos têm health check `healthy`.
- **CONCLUÍDO:** reinicialização dos containers MOVY e persistência dos bancos/versões de migrations foram confirmadas. O PostgreSQL existente no host em 5432 foi deixado intacto.
- **CONCLUÍDO — dados preservados:** leitura Redis após a suíte confirmou os mesmos 13 jobs failed na fila BullMQ `domain-events`. Oito são antigos, sem payload e sem linha outbox correspondente; cinco são eventos sintéticos de teste já dead-lettered por tipo não suportado pelo worker de expiração. Os testes usam filas aleatórias; o teste de aplicação compara a fila compartilhada por leitura. Nenhum job foi repetido, removido ou processado.
- **CONCLUÍDO:** reconciliação periódica de jobs ausentes na outbox; teste de integração prova recuperação com PostgreSQL e BullMQ reais, sem usar a fila compartilhada.
- **PENDENTE P2:** alertas, regra de retenção por idade e recuperação supervisionada de dead-letter antes de produção; a reconciliação não substitui controles operacionais.
- **CONCLUÍDO:** sem remoção de containers, volumes ou dados. Volumes `movy-cycle03_postgres-data` e `movy-cycle03_redis-data` permanecem ativos.

## GitHub

- **CONCLUÍDO:** remoto oficial `https://github.com/WallaceM2/Movy.git` existe; `origin/main` permanece no SHA base conhecido. Consulta somente leitura confirmou que o repositório está **público** e a conta conectada tem acesso de escrita/admin; a visibilidade pública foi confirmada pelo proprietário como intencional.
- **CONCLUÍDO:** workflow revisado; SHA incorreto de `pnpm/action-setup` corrigido para o commit oficial assinado. Permissões do job são `contents: read`.
- **PENDENTE:** execução do workflow no GitHub. Existem commits locais revisados, mas este ciclo não autoriza push; as mudanças ainda não foram enviadas e o CI remoto não foi executado.

## Pendências e critérios de aceite

- **PENDENTE:** revisão final do proprietário e execução de CI no GitHub após autorização separada para push.
- **PENDENTE:** revisão e aprovação do proprietário. A Fase 2 não foi iniciada.
- **PENDENTE DE DECISÃO OPERACIONAL:** ambientes de produção, região, política de backups/RPO/RTO, retenção LGPD e gestão de chaves.
- **PENDENTE P2:** definir referência/anonimização do criador de transação (`created_by_user_id`) antes de qualquer posting. Nenhum lançamento financeiro é implementado.
- **PENDENTE FORA DO ESCOPO:** MFA, recuperação/cadastro, provisionamento de administrador, domínio de viagens, provedor externo e apps funcionais.

## Próximo passo

Revisar [a auditoria do Ciclo 05](audit-cycle05.md), os seis commits locais e os dois relatórios que permaneceram fora deles. A visibilidade pública é intencional; não houve push. Solicitar/autorização separada antes de enviar os commits e executar o CI remoto. Não avançar para a Fase 2 sem aprovação própria.
