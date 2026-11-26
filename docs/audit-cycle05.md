# Revisão final — Ciclo 05

**Data:** 2026-11-26
**Escopo:** alterações locais da Fase 1, segurança antes de commit, serviços MOVY de desenvolvimento/teste e organização Git.
**Situação da Fase 1:** **PARCIAL**. As validações locais passaram; revisão do proprietário e CI remoto ainda estão pendentes.

## Inventário e preservação

No início havia **97 caminhos**: 16 modificados rastreados e 81 arquivos não rastreados. Não havia staged, exclusões, renomeações ou conflitos. Nenhum arquivo foi removido, descartado, resetado, guardado em stash ou sobrescrito. A branch inicial era `main`, no base `0ab127ed7eefca176f38f3f51e58c106d114ba1f`, com upstream `origin/main` no mesmo SHA e remoto oficial `https://github.com/WallaceM2/Movy.git`.

Foram revisados os 97 caminhos iniciais, além deste relatório novo. Os cinco commits de implementação/CI abaixo incluem 84 caminhos. O commit de documentação inclui 12 caminhos; assim, **96 caminhos foram registrados em commits locais**, sem incluir os dois relatórios locais abaixo. O histórico remoto permaneceu no SHA base.

| Caminhos fora dos commits | Motivo | Estado |
| --- | --- | --- |
| `docs/docker-diagnosis-cycle02.md` | Relatório local com detalhes do host/Windows e contexto operacional do Docker. | Preservado sem alteração; não incluído no histórico do repositório público. |
| `docs/docker-diagnosis-cycle03.md` | Relatório local com detalhes do host/Windows e contexto operacional do Docker. | Preservado sem alteração; não incluído no histórico do repositório público. |

O `.env.local` de infraestrutura permaneceu ignorado e fora do índice. Nenhum arquivo `.env` está rastreado. Arquivos de cache, `dist`, cobertura e dependências locais também ficaram fora dos commits.

## Revisões e correções

- Releitura da configuração do monorepo, dez workspaces, dependências, lockfile, API, migrations, banco, autenticação, autorização, auditoria, filas/outbox, ledger, infraestrutura, documentação e workflow CI.
- A validação de ambiente do CLI de migrations agora exige `DATABASE_SSL=true` quando `NODE_ENV=production`, como a inicialização da API. Testes cobrem ausência, valor falso e valor verdadeiro.
- Configuração da API rejeita CORS wildcard, duplicatas e origens com caminho; exige TLS em PostgreSQL e Redis na produção.
- A migration `1795651200000-OutboxQueueReconciliation` recusa downgrade destrutivo; o teste garante que `down()` não execute SQL. Alterações futuras de schema aplicado seguem migrations compensatórias.
- O relay da outbox verifica o job BullMQ pelo ID estável e só recria um job ausente. A integração usa uma fila aleatória isolada e verifica recuperação real com PostgreSQL e Redis.
- Ledger segue sem serviço de posting ou movimentação real. Débito/crédito, moeda, reversão, idempotência, concorrência, rollback e imutabilidade são validados pelo banco e testes; não há saldo operacional.

## Validação executada

| Verificação | Resultado |
| --- | --- |
| `pnpm install --frozen-lockfile --offline --ignore-scripts` | Aprovado; lockfile congelado e os 10 workspaces reconhecidos. |
| `pnpm build` | Aprovado; API compilada. Os outros workspaces não declaram tarefa de build nesta fase. |
| `pnpm lint` | Aprovado; ESLint da API sem warnings. |
| `pnpm typecheck` | Aprovado; TypeScript estrito da API. |
| `pnpm test` | Aprovado: 16 suítes, 48 testes unitários/HTTP. |
| `pnpm test:integration` | Aprovado: 6 suítes, 28 testes com PostgreSQL 18/PostGIS 3.7 e Redis 8.2 reais locais. |
| `migration:show` em `movy_test` | Aprovado; nenhuma migration pendente. A integração executa migrations idempotentemente e testa rollback transacional de uma migration sintética que falha. |
| Cobertura Jest unitária | 65,17% statements; 53,81% branches; 54,83% funções; 66,11% linhas. Não há meta de cobertura aprovada. |
| `pnpm check:structure` | Aprovado; dez workspaces e caminhos-base presentes. |
| `pnpm audit` | Aprovado; nenhuma vulnerabilidade conhecida reportada. |
| `git diff --check` | Aprovado; sem erros de whitespace. Avisos CRLF/LF do Git são normalização de fim de linha. |

A API Nest é inicializada pela suíte de integração de aplicação. O smoke test do processo compilado, endpoints health, Swagger e CORS já havia sido executado no Ciclo 04; não é atribuído como teste novo deste ciclo.

## Segurança e serviços preservados

- Varredura alternativa de alta confiança no workspace e histórico acessível não encontrou padrões de chave privada PEM, AWS access key, token GitHub ou JWT literal. Nenhum valor secreto foi exibido. `gitleaks` não estava instalado; nenhuma ferramenta extra foi instalada.
- `pnpm audit` passou após os overrides de `glob` e `minimatch` já registrados em ADR-0027.
- Os serviços Docker MOVY permaneceram em execução e saudáveis durante a revisão: `movy-cycle03-postgres-1` e `movy-cycle03-redis-1`. Não houve reinício, exclusão, limpeza de volumes ou operações em serviços de outros projetos.
- Leitura posterior à integração confirmou **13 jobs failed** em `domain-events`, a mesma contagem registrada anteriormente. Os testes usaram filas aleatórias; o teste de aplicação verifica a fila compartilhada por leitura. Nenhum job foi repetido, reprocessado, removido ou alterado.
- Oito jobs antigos seguem com origem desconhecida, payload vazio e sem linha de outbox correspondente. Cinco são referências de eventos sintéticos já dead-lettered. Não foi inventada uma causa para os oito antigos.
- A visibilidade pública do repositório é intencional segundo o proprietário. Os dois relatórios operacionais específicos do host permanecem fora dos commits.

## Commits locais

| Hash completo | Mensagem | Conteúdo |
| --- | --- | --- |
| `6b63b6a523b65b4f9a7ec0345ddb68e1619ceb56` | `chore(monorepo): define workspace tooling and CI` | pnpm/Turbo, lockfile, manifests da API, scripts de estrutura/desenvolvimento, configs de TypeScript/Jest/ESLint, template de ambiente e workflow CI. |
| `7218f5af63f8e1d4de4e14f06dcec756cfd0401e` | `feat(database): add PostgreSQL and PostGIS foundation` | DataSource, config de banco, entidades, migrations e testes PostgreSQL/PostGIS. |
| `9d0e9ba4b57fbbc3f2053163d2b49b220551a6a3` | `feat(api): add authentication and HTTP foundation` | Bootstrap Nest, auth, sessões, RBAC, auditoria, validação, logging, HTTP, health e testes associados. |
| `a2e69d8f45811687f5eb29fcba861d43c11eb7a4` | `feat(queues): add durable BullMQ outbox processing` | Outbox, relay, BullMQ, idempotência, retry, scheduler e integrações Redis isoladas. |
| `fadd5e7d473ac38179e1bfd9f5980d37ce0d1a04` | `feat(ledger): add double-entry integrity foundation` | Contratos/validação estrutural do ledger e testes unitários. |

O commit que contém este relatório documental é o sexto da sequência. Seu hash não pode ser escrito no próprio conteúdo do commit; ele é apresentado no relatório final da entrega.

## GitHub e próximos critérios

- `main` contém os commits locais desta revisão; `origin/main` permaneceu em `0ab127ed7eefca176f38f3f51e58c106d114ba1f`.
- **Nenhum push, publicação ou deploy foi feito.** O CI do GitHub não executou e não há resultado remoto a declarar.
- A Fase 1 continua **PARCIAL** até a revisão/aprovação do proprietário e a execução remota do CI após autorização separada para push.
- Pendências de produção: configuração de backup/PITR e restore, RPO/RTO, alertas e recuperação supervisionada de dead-letter, gestão/rotação de chaves, papéis separados de banco, retenção LGPD e decisão de anonimização do criador do ledger antes de posting.
- MFA, recuperação/provisionamento de conta, viagens, pagamentos, provedores externos, apps funcionais e Fase 2 permanecem fora do escopo atual.
