# Roadmap MOVY

Este roadmap é técnico e não substitui descoberta de produto, operação, requisitos legais ou planejamento comercial.

## Fase 0 — Preparação do ambiente e arquitetura

**Estado:** concluída e revisada em 2026-11-25.

- Inventário de ambiente, GitHub e ferramentas.
- Estrutura inicial do monorepo.
- Arquitetura, segurança, modelo lógico e princípios do ledger documentados.
- Repositório oficial criado e conectado.

## Fase 1 — Fundação do Backend

**Estado:** implementação e validações locais concluídas. A auditoria consolidada do Ciclo 13 considera a fundação pronta com ressalvas para decisão formal; a Fase 1 permanece PARCIAL até decisão do proprietário. CI remoto e validação operacional de produção continuam pendentes.

- API modular NestJS, configuração fail-fast, logs, exceções, health, versionamento URI e Swagger fora de produção.
- TypeORM, migration PostgreSQL/PostGIS, entidades, índices e integridade referencial.
- Redis/BullMQ, outbox transacional, retry, leases, dead-letter e idempotência.
- Autenticação por senha, sessão rotativa, RBAC e auditoria append-only.
- Schema e regras do ledger de partidas dobradas, sem movimentação real.
- Testes unitários/HTTP e integração real com PostgreSQL/PostGIS e Redis.
- PostgreSQL/PostGIS e Redis locais passaram health checks e testes de integração real; dados e volumes foram preservados.
- Ciclo 04 corrigiu isolamento dos workers em teste, logs de erro 5xx e divergência entre entidades TypeORM e migrations. A revisão também adicionou migration e recuperação idempotente para jobs outbox ausentes; verificações de API e integrações reais passaram.
- Auditoria completa do lockfile encontrou e corrigiu duas vulnerabilidades moderadas de dependências de desenvolvimento; `pnpm audit` passou depois dos overrides.
- Ciclo 07 exige `NODE_ENV` explícito, TLS de PostgreSQL/Redis e senha Redis forte em produção; CORS production aceita somente HTTPS e Swagger permanece desabilitado.
- CI mantém auditorias de dependências de produção e do lockfile completo. Os testes locais passaram; execução de CI remoto depende de revisão e autorização separada para push.
- Antes de produção, planejar retenção/alertas de dead-letter, backups e política de dados financeiros/LGPD. A reconciliação periódica de jobs ausentes já tem migration e teste de integração.

## Fase 2 — Identidade e domínio de mobilidade

**Ciclo 01 — Autorização backend:** implementado e validado localmente; aguardando revisão do proprietário. Nenhum ciclo posterior é iniciado automaticamente.

- Decidir cadastro, recuperação de conta, verificação e eventual OIDC/MFA.
- Refinar perfis, veículos, áreas de serviço e autorização por recurso.
- Implementar solicitação, despacho, estados da viagem e política de localização.
- Definir contratos de eventos em tempo real e consistência após reconexão.
- Depende do aceite da Fase 1 e aprovação explícita da MOVY.

## Fase 3 — Operação financeira controlada

- Aprovar plano de contas, regras comerciais e governança financeira.
- Implementar posting, reconciliação, reversões e projeções somente após aprovação do modelo.
- Definir controles operacionais, suporte, limites e trilha de revisão.
- Selecionar integração financeira apenas após decisão comercial, jurídica e de risco.

## Fase 4 — Preparação do piloto em Caruaru

- Operação, suporte, observabilidade e resposta a incidentes.
- Testes de carga, acessibilidade, dispositivos, privacidade e recuperação.
- Critérios de entrada, interrupção, rollback e expansão aprovados pela operação.
- Lançamento e comunicação pública dependem de autorização própria.

## Governança de fases

Requisitos, riscos, responsáveis e critérios de aceite devem estar registrados antes de implementar. Mudanças arquiteturais atualizam `DECISIONS.md`. Nenhuma fase posterior começa automaticamente.
