# Roadmap

Este roadmap é técnico e não substitui descoberta de produto, operação, requisitos legais ou planejamento comercial.

## Fase 0 — Preparação do ambiente e arquitetura

**Estado:** preparada em 2026-11-25. Aguardando aprovação para avançar.

- Inventariar ambiente, GitHub e ferramentas.
- Criar o esqueleto do monorepo.
- Definir arquitetura, segurança, modelo inicial de dados e princípios do ledger.
- Não implementar funcionalidades de produto.

## Fase 1 — Fundação executável

**Estado:** aprovada e em implementação desde 2026-11-25.

- Fechar versões e compatibilidade de dependências e gerar lockfile.
- Instanciar esqueleto técnico mínimo de Expo, NestJS e Next.js sem fluxos fictícios.
- Definir contrato OpenAPI, validação, logging estruturado, configuração e health checks.
- Criar migrações iniciais revisadas, papéis de banco e integração de PostGIS.
- Preparar CI com lint, typecheck, testes e análise de dependências.

## Fase 2 — Domínio de mobilidade

- Refinar identidade, perfis de passageiro/motorista, veículos e áreas de serviço.
- Implementar solicitação, despacho, estados da viagem e autorização por recurso.
- Adicionar localização e atualização em tempo real com retenção e consentimento definidos.
- Exercitar idempotência, filas e recuperação após falhas.

## Fase 3 — Operação financeira controlada

- Implementar núcleo e persistência do ledger de partidas dobradas.
- Adicionar reconciliação, reversões, auditoria e controles de saldo.
- Somente após definição comercial, jurídica e de risco, selecionar integração financeira.
- Não armazenar dados de cartão nem integrar provedores nesta Fase 0.

## Fase 4 — Preparação para piloto em Caruaru

- Operação, suporte, observabilidade e resposta a incidentes.
- Testes de carga, acessibilidade, dispositivos, privacidade e recuperação.
- Critérios de entrada, interrupção e expansão definidos com a operação.
- Lançamento e comunicação pública dependem de autorização própria.

## Critérios para iniciar cada fase

Requisitos, riscos, responsáveis e critérios de aceite devem estar registrados antes de implementar. Mudanças na arquitetura devem atualizar DECISIONS.md. Nenhuma fase posterior começa automaticamente.
