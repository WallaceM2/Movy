# Auditoria consolidada da Fase 1 — Ciclo 13

**Data:** 2026-11-27

**Resultado:** **B — pronta com ressalvas documentadas para decisão formal do proprietário.**

**Estado da fase:** **PARCIAL** até decisão formal posterior a esta auditoria.

## Escopo e base de evidências

Esta revisão consolidou `README.md`, `docs/PROJECT_STATUS.md`, `docs/ROADMAP.md`, `docs/architecture.md`, `docs/data-model.md`, `docs/security.md`, `docs/development-environment.md`, `docs/DECISIONS.md`, `infrastructure/README.md`, os relatórios dos Ciclos 04, 05 e 11, o workflow local e os testes existentes. As classificações distinguem fundação técnica de produto comercial completo.

As evidências de serviços reais são históricas: os relatórios dos Ciclos 04/05 e o status do Ciclo 07 registram testes locais com PostgreSQL 18/PostGIS 3.7 e Redis 8.2, migrations e filas isoladas. No Ciclo 12, os testes unitários/HTTP foram repetidos: 17 suítes e 58 testes passaram; também passaram typecheck sem emissão, compilação TypeScript sem emissão com a configuração de build, lint, verificação estrutural e auditorias de dependências. Esses resultados não equivalem a execução do workflow no GitHub.

No Ciclo 13, nenhuma conexão, migration, teste de integração, operação Redis, fila ou container foi executado. A validação atual limita-se à documentação, integridade Git, `git diff --check` e verificação estrutural. Testes e build não foram repetidos porque a alteração é somente documental.

## Matriz dos componentes

| Componente | Classificação | Evidência e limite |
| --- | --- | --- |
| Monorepo, pnpm, Turborepo e dez workspaces | **Implementado e testado** | Lockfile congelado, scripts e CI configurados; a verificação estrutural confirma dez workspaces. Somente `@movy/api` declara scripts de build, lint, typecheck e testes; os outros nove permanecem esqueletos. |
| API NestJS, configuração, erros, logs, health, versionamento e OpenAPI | **Implementado e testado** | Testes unitários/HTTP e evidência histórica de inicialização Nest e health. Não há endpoints de viagens, produto ou pagamentos fictícios. |
| PostgreSQL, PostGIS, modelo inicial e migrations | **Implementado e testado** | Evidência histórica de integração local, extensão, constraints, índices, triggers, rollback sintético e estado sem migrations pendentes em `movy_dev`/`movy_test`. Não foi revalidado neste ciclo e não comprova ambiente de produção. |
| Autenticação, sessões, JWT e refresh tokens | **Implementado e testado** | Testes unitários/HTTP e integração local histórica cobrem login, hashing, rotação, revogação e sessão. Cadastro/recuperação pública, MFA, OIDC e provisionamento do administrador inicial não existem. |
| RBAC e autorização de recursos | **Parcialmente implementado** | Papéis, permissões e guards existem e foram testados no escopo atual. `PermissionsGuard` permite rotas sem metadados; autorização por titularidade/escopo deve ser implementada junto aos futuros domínios. A ressalva consta em ADR-0031 e na documentação de segurança. |
| Auditoria | **Implementado e testado** | Eventos transacionais e trigger append-only foram exercitados em integração local histórica. Política operacional de retenção, anonimização e revisão de acessos ainda depende de decisão. |
| Redis e BullMQ | **Implementado e testado** | Integração local histórica e testes de filas isoladas. Não há Redis gerenciado, autenticação gerenciada ou validação de operação em produção. |
| Outbox, retries, dead-letter e idempotência | **Implementado com ressalvas** | Persistência, relay, leases, consumidor idempotente e reconciliação de job ausente foram testados com fila isolada. O produtor funcional atual é a expiração de sessão; eventos de viagens e financeiro ainda não existem. Operação, retenção e alertas de dead-letter estão pendentes. |
| Ledger de partidas dobradas | **Implementado com ressalvas** | Schema, imutabilidade, moeda, balanceamento, idempotência, reversão e integridade transacional foram testados, inclusive em banco local real conforme evidências anteriores. Não há serviço de posting, saldos operacionais, contas comerciais aprovadas nem movimentação financeira real. |
| Configuração de produção e TLS PostgreSQL | **Implementado com ressalvas** | Validação compartilhada API/CLI, rejeição de parâmetros TLS na URL e `rejectUnauthorized: true` no objeto encaminhado ao ponto de construção do pool têm testes unitários. O teste usa o driver PostgreSQL do TypeORM e substitui o construtor de `Pool` por stub. Não houve handshake, `pg.Pool` real, validação de certificado contra servidor real ou comprovação do comportamento interno do pool. |
| Workflow CI e auditoria de dependências | **Implementado com ressalvas** | Workflow local configurado com serviços efêmeros, ações fixadas por SHA, instalação congelada, auditorias, quality checks e testes de integração. Comandos locais passaram nos ciclos registrados; o CI remoto do GitHub não foi executado. |
| Documentação técnica e ambiente local | **Implementado com ressalvas** | Arquitetura, modelo de dados, segurança, decisões, ambiente e instruções locais estão documentados. A operação de produção não está implementada nem validada; a classificação da fase permanece parcial. |
| Operação e infraestrutura de produção | **Pendente** | Backups/PITR e restauração, RPO/RTO, monitoramento, alertas, gestão/rotação de segredos, papéis de banco de runtime/migrator, procedimento de dead-letter e validação de implantação não foram configurados. |
| Aplicações funcionais, viagens, despacho, preços e pagamentos | **Pendente / fora do escopo da Fase 1** | Mobile, painel e site continuam esqueleto; domínios e integrações de negócio devem seguir fases e aprovações próprias. Não há provedores financeiros reais. |

## Política TLS: evidência precisa

O validador compartilhado rejeita `ssl`, `sslmode`, `sslcert`, `sslkey`, `sslrootcert`, `sslnegotiation` e `uselibpqcompat` na query de `DATABASE_URL`, inclusive nomes percent-encoded e variações de caixa; escapes percentuais sintaticamente malformados também são rejeitados. Produção exige `DATABASE_SSL=true`.

O teste utiliza o driver PostgreSQL do TypeORM e substitui o construtor do `Pool` por um stub, capturando os argumentos encaminhados pelo driver ao ponto de construção do pool, sem estabelecer conexão de rede. A evidência comprova que a configuração entregue inclui `ssl: { rejectUnauthorized: true }` nos caminhos da API e CLI. Ela **não** comprova handshake TLS, validação de certificado contra PostgreSQL real nem o comportamento interno de conexão do `pg.Pool`.

## Pendências operacionais e distinção de prontidão

### Para encerrar formalmente a Fase 1

- Decisão formal do proprietário após revisar esta matriz e os commits locais.
- Execução verde do workflow no GitHub. O workflow está configurado e os comandos locais foram executados, mas o CI remoto não foi executado.
- Manter explícito que a evidência TLS é de configuração entregue ao stub; a conexão/certificado reais ainda não foram exercitados.

### Necessárias antes de produção ou piloto

- Teste de conexão TLS contra PostgreSQL de homologação/produção com cadeia de certificados aprovada.
- Backups/PITR, restauração praticada, RPO/RTO aprovados, monitoramento e alertas.
- Redis gerenciado e modelo de autenticação operacional aprovado. A API suporta senha e TLS, mas autenticação gerenciada não está integrada; gestão de segredos e rotação também estão pendentes.
- Runbook para falhas, filas atrasadas, dead-letter, replay e reconciliação.
- Papéis PostgreSQL separados, retenção/anonimização LGPD, governança e resposta a incidentes.
- Validação operacional de deployment, carga, recuperação e segurança do ambiente.

### Não bloqueiam a decisão sobre a fundação de desenvolvimento

As evidências locais existentes de API, migrations, PostgreSQL/PostGIS, Redis/BullMQ, testes e tooling sustentam a fundação de desenvolvimento. A falta de handshake e CI remoto deve permanecer explicitamente como ressalva e precisa ser resolvida antes de declarar esses itens validados em rede ou liberar operação; não se afirma que produção está pronta.

## Git e decisão

No início, `main` estava em `44d807f86b64a1f83bf4392e0acdffca3cceb6a3`, doze commits à frente da referência **local** `origin/main` (`0ab127ed7eefca176f38f3f51e58c106d114ba1f`). A consulta remota anterior falhou com `Empty reply from server`; o estado vivo do GitHub não foi confirmado e não houve nova tentativa. Os doze commits anteriores foram preservados. Este ciclo cria somente um commit local documental; os dois relatórios Docker permanecem não rastreados e fora do commit. Não houve push.

**Decisão B:** a fundação está pronta com ressalvas documentadas para uma decisão formal do proprietário. Isso não encerra automaticamente a Fase 1: `PROJECT_STATUS.md` permanece **PARCIAL** até a decisão formal. A Fase 2 não foi iniciada.
