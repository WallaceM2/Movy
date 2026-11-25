# MOVY

Fundação técnica da plataforma de mobilidade urbana MOVY, com lançamento inicial planejado para Caruaru, Pernambuco.

## Estado atual

O repositório contém a fundação documental e estrutural da Fase 0. A Fase 1 — Fundação do Backend foi aprovada em 2026-11-25 e está em implementação. Os aplicativos ainda não têm telas, fluxos de produto ou integração com serviços externos.

## Estrutura

- **apps/mobile**: aplicativo Android e iOS com Expo e React Native.
- **apps/admin**: painel Next.js.
- **apps/website**: site Next.js.
- **services/api**: API modular em NestJS.
- **packages/**: contratos, validação, cliente HTTP, design system, configuração e núcleo financeiro.
- **infrastructure**: Compose local e documentação de operação.
- **docs**: arquitetura, dados, segurança, ambiente, decisões, status e roadmap.

## Começar

Node.js 24.21.0 e pnpm 11.25.0 são a linha de trabalho inicial registrada. Confira [docs/development-environment.md](docs/development-environment.md) para o inventário e as limitações atuais do ambiente.

Para conferir a estrutura, sem instalar dependências:

    node scripts/check-structure.mjs

Para executar a API e os frontends, primeiro serão necessários os manifests e dependências de cada aplicação, que serão definidos na Fase 1.

## Documentação

- [Arquitetura](docs/architecture.md)
- [Modelo de dados](docs/data-model.md)
- [Segurança](docs/security.md)
- [Ambiente de desenvolvimento](docs/development-environment.md)
- [Decisões técnicas](docs/DECISIONS.md)
- [Status](docs/PROJECT_STATUS.md)
- [Roadmap](docs/ROADMAP.md)
- [Infraestrutura local](infrastructure/README.md)
