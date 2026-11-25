# Decisões técnicas

Registro inicial. As decisões podem evoluir por ADR, preservando data, contexto e impacto.

| ID | Decisão | Motivo e consequência |
| --- | --- | --- |
| ADR-0001 | pnpm workspace com Turborepo | Um único repositório para apps, API e bibliotecas. Dependências e versão de ferramentas serão travadas em lockfile na Fase 1. |
| ADR-0002 | API NestJS como monólito modular | Mantém um deploy e uma fronteira transacional enquanto o produto e a operação amadurecem. Extrair serviços exige evidência de escala ou autonomia operacional. |
| ADR-0003 | Next.js separado para painel e site | Admin e site têm ciclos de acesso, conteúdo e segurança distintos; ambos consomem a API e não acessam o banco diretamente. |
| ADR-0004 | Expo SDK 58 e React Native 0.88 como baseline móvel | Linha estável publicada em outubro de 2026. Bibliotecas nativas devem seguir a matriz Expo e ser fixadas no lockfile. |
| ADR-0005 | PostgreSQL 18 com PostGIS 3.7 | Dados relacionais transacionais e consultas geoespaciais no mesmo sistema. PostGIS 3.7 declara compatibilidade com PostgreSQL 18. |
| ADR-0006 | Redis 8.2 e BullMQ para trabalho assíncrono | Redis 8.2 é linha estendida escolhida para estabilidade. O banco de filas não é fonte de verdade de domínio. |
| ADR-0007 | Outbox transacional | Eventos publicados a workers partem de registros gravados na mesma transação do domínio, reduzindo perda entre commit e enfileiramento. Consumidores são idempotentes. |
| ADR-0008 | Ledger imutável de partidas dobradas | Lançamentos publicados são append-only e balanceados por moeda; correções são novas transações de reversão. Valores são inteiros em unidade mínima monetária. |
| ADR-0009 | PostGIS como referência espacial | Índices GiST e tipos geográficos suportam busca por proximidade; caches espaciais serão descartáveis e reconstruíveis. |
| ADR-0010 | REST versionada para comandos; WebSocket para eventos vivos | REST favorece contratos estáveis e replay por leitura; WebSocket atende atualizações em tempo real. Estado deve poder ser recuperado por API após reconexão. |
| ADR-0011 | Contratos compartilhados com fronteiras claras | O pacote validation mantém schemas; api-client será gerado do contrato OpenAPI; shared contém apenas tipos e utilitários neutros. |
| ADR-0012 | Credenciais e serviços reais fora desta fase | Nenhuma credencial real, pagamento, mensagem ou publicação externa será configurada sem autorização e análise de requisitos. |

## Decisões pendentes

- Provedor e fluxo de identidade (OTP, senha ou OIDC), após avaliação operacional e de recuperação de conta.
- Provedores de mapas, geocodificação e mensageria.
- Hospedagem, região de dados, arquitetura de produção e gestão de chaves.
- ORM/query builder e ferramenta de migrações após compatibilidade com PostGIS e requisitos do ledger.
- Tempos de retenção por categoria de dado, RPO/RTO e SLOs.
- Modelo comercial de tarifas, repasses, cancelamentos e regras financeiras.

## Referências de versão consultadas

- Node.js 24 LTS; Node 24.21.0 no ambiente.
- pnpm 11.25.0 instalado e fixado no projeto; pnpm 11 suporta Node 24.
- Turborepo 2.11.13; TypeScript 6.0.
- Expo SDK 58 / React Native 0.88; NestJS 12; Next.js 16.
- PostgreSQL 18 / PostGIS 3.7; Redis 8.2.
- Jest 30.5; Playwright 1.65; Maestro: versão a fixar na Fase 1 após validar plataforma e CLI.

As versões de framework e ferramentas são um baseline consultado em 2026-11-25. A Fase 1 deve conferir novamente compatibilidade, atualizações de segurança e versões de patch antes de gerar lockfile.
