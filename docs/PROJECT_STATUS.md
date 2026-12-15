# Status do projeto

**Atualizado em:** 2026-12-08 | **Fase:** 2 — Ciclo 01 | **Situação:** implementação e validações locais concluídas; aguardando revisão do proprietário.

## Fase 2 — Ciclo 01: autorização fail-closed e autorização por recurso

- **IMPLEMENTADO:** quatro guards globais validam política explícita do handler, JWT/sessão, RBAC e autorização contextual do recurso, nessa ordem. Política ausente, ambígua, herdada ou em nível de classe nega acesso.
- **IMPLEMENTADO:** decorators explícitos para rotas públicas, autenticadas, com permissões e com escopo por recurso. O registry exige resolver server-side único por tipo; não existem resolvers de mobilidade concretos nesta etapa.
- **IMPLEMENTADO:** autorização por recurso exige permissão e ownership, vínculo ou escopo obtidos no servidor; identidade administrativa não concede bypass. Serviços de domínio devem repetir a verificação dentro da transação para evitar TOCTOU.
- **VALIDAÇÃO LOCAL:** quatro suítes focadas, 23 testes, lint, typecheck e build foram aprovados. O relatório [phase2-cycle01.md](phase2-cycle01.md) registra escopo, evidências e limitações.
- **NÃO EXECUTADO:** integração real com PostgreSQL/Redis. Esta worktree não tem `.env` nem URLs de teste no processo; além disso, a suíte completa inclui `database.integration.spec.ts`, que executa migration no teste de rollback. Nenhum teste de integração ou serviço foi iniciado nesta validação.
- **RESSALVA:** a base genérica não implementa endpoints de negócio nem resolvers concretos; cada domínio futuro precisa fornecer sua própria política e testes de ownership.
## Implementação

- **CONCLUÍDO:** os dez workspaces, manifests, lockfile e workflow inicial de CI estão definidos; os apps mobile e web permanecem sem telas ou funcionalidades simuladas.
- **CONCLUÍDO:** API modular NestJS com validação fail-fast de ambiente, tratamento de exceções, logs estruturados com redação, health checks, versionamento URI, OpenAPI e limites de entrada.
- **CONCLUÍDO:** PostgreSQL/PostGIS com TypeORM, migrations transacionais e versionadas, relacionamentos, constraints e índices.
- **CONCLUÍDO:** autenticação Argon2id, access JWT curto, refresh opaco rotativo por hash, sessões revogáveis, rate limit Redis e RBAC.
- **CONCLUÍDO:** auditoria append-only e outbox transacional com leases, idempotência, retry limitado, dead-letter e reconciliação.
- **CONCLUÍDO:** base do ledger de partidas dobradas com quantias inteiras, moeda, idempotência, reversão referenciada, balanceamento e imutabilidade. Não há posting service nem movimentações reais.
- **CONCLUÍDO — Ciclo 07:** `NODE_ENV` explícito na API e CLI; produção requer TLS no PostgreSQL/Redis e senha Redis de pelo menos 32 caracteres. Swagger é proibido em produção; CORS de produção é HTTPS-only. HTTP local é restrito a loopback.
- **SUPERSEDIDO — Ciclo 01 da Fase 2:** a política anterior permitia rotas sem metadata de permissão; agora cada handler HTTP exige política explícita method-only e a cadeia global falha fechada.
- **CONCLUÍDO — Ciclo 07:** documentação pública revisada para remover estado operacional desnecessário e alinhar as políticas atuais.
- **CONCLUÍDO — Ciclo 09:** a query de `DATABASE_URL` rejeita parâmetros que poderiam controlar TLS no `pg-connection-string`, inclusive nomes percent-encoded, repetidos e com variação de caixa. A API e a CLI compartilham a política de validação.
- **CONCLUÍDO — Ciclo 10:** revisão independente confirmou que não houve conexão externa nem handshake TLS; apontou falta de evidência direta da configuração entregue ao pool e de caso para escape percentual malformado.
- **CONCLUÍDO — Ciclo 11:** escapes percentuais malformados na query agora são rejeitados com erro controlado. API Nest e CLI constroem URL, TLS e pool pelo mesmo validador. O teste utiliza o driver PostgreSQL do TypeORM e substitui o construtor do `Pool` por um stub, capturando os argumentos encaminhados pelo driver ao ponto de construção do pool, sem estabelecer conexão de rede.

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

## Validação do Ciclo 11

- **CONCLUÍDO:** testes direcionados do validador, ambiente da API e DataSource: 3 suítes, 18 testes aprovados.
- **CONCLUÍDO:** suíte completa do monorepo: 17 suítes, 58 testes aprovados, incluindo testes unitários e HTTP.
- **CONCLUÍDO:** `pnpm build`, `pnpm typecheck`, `pnpm lint` e `pnpm check:structure` passaram. Uma primeira execução de typecheck apontou apenas o tipo união do TypeORM no teste; o teste foi estreitado para PostgreSQL e a execução repetida passou.
- **CONCLUÍDO:** `pnpm audit --prod` e `pnpm audit` não encontraram vulnerabilidades conhecidas.
- **CONCLUÍDO:** varredura local de padrões de alta confiança não encontrou segredos nem arquivos de ambiente preenchidos rastreados.
- **NÃO EXECUTADO:** handshake TLS, conexão PostgreSQL, migrations e testes de integração no Ciclo 11. Os testes não usam o `pg.Pool` real nem comprovam seu comportamento interno de conexão, handshake ou validação de certificado contra servidor PostgreSQL. A evidência unitária comprova somente a configuração encaminhada pelo TypeORM ao ponto de construção do pool.
- **NÃO EXECUTADO:** CI remoto. `origin/main` local continua na referência conhecida; a consulta remota anterior terminou com `Empty reply from server`, então o estado atual do GitHub não foi confirmado ao vivo.
- **PRESERVADO:** os bancos locais `movy_dev` e `movy_test` permanecem distintos conforme os ciclos anteriores; este ciclo não leu nem conectou a nenhum dos dois. A auditoria do Ciclo 10 não identificou configuração de banco externo/de produção.

## Auditoria consolidada do Ciclo 13

- **DECISÃO TÉCNICA: B — pronta com ressalvas documentadas para decisão formal.** A fundação backend foi validada localmente, incluindo integração real histórica com PostgreSQL/PostGIS e Redis; não há evidência de validação operacional de produção.
- A matriz por componente, evidências históricas, limitações e pendências operacionais está em [auditoria consolidada da Fase 1](audit-phase1-cycle13.md).
- **PENDENTE:** CI remoto no GitHub e handshake TLS com servidor PostgreSQL real. Estes itens impedem afirmar CI remoto/negociação TLS validados, mas não foram executados neste ciclo documental.
- **PENDENTE DE PRODUÇÃO:** backups/PITR e restauração testada, RPO/RTO, monitoramento/alertas, operação de dead-letter, Redis gerenciado/autenticado, papéis e segredos operacionais e validação de implantação.
- **NÃO EXECUTADO NO CICLO 13:** testes, build, typecheck e lint; a alteração deste ciclo é documental. As últimas execuções locais registradas ocorreram no Ciclo 12.

## GitHub e publicação

- **CONCLUÍDO:** os doze commits anteriores permanecem intactos na `main`; este ciclo acrescenta somente um commit documental local.
- **CONCLUÍDO:** `docs/docker-diagnosis-cycle02.md` e `docs/docker-diagnosis-cycle03.md` foram preservados fora dos commits.
- **PENDENTE:** a referência local `origin/main` aponta para `0ab127ed7eefca176f38f3f51e58c106d114ba1f`; a consulta remota terminou com `Empty reply from server`, então o estado vivo do GitHub não foi confirmado. CI remoto aguarda acesso remoto e autorização separada para push.
- **NÃO EXECUTADO:** push, deploy, mudança de visibilidade ou publicação.

## Pendências para produção e fases futuras

- **PENDENTE:** backups/PITR, restauração testada, RPO/RTO, alertas, recuperação supervisionada de dead-letter, secret manager, rotação de chaves e papéis separados para runtime/migrator do banco.
- **PENDENTE:** decisões de retenção, base legal e anonimização LGPD, inclusive referência do criador no ledger antes de posting.
- **PENDENTE:** política de provisionamento administrativo, MFA e recuperação de conta.
- **FORA DO ESCOPO:** viagens, pagamentos, provedores externos e clientes mobile/web funcionais.
- **CONCLUÍDO:** a Fase 1 foi formalmente encerrada pelo proprietário como fundação de desenvolvimento concluída com ressalvas; a Fase 2 foi autorizada para o Ciclo 01.

## Próximo passo

Revisar e aprovar formalmente o Ciclo 01. O próximo ciclo depende de autorização própria; não iniciar trabalho adicional automaticamente.
