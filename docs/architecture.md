# Arquitetura inicial

## Princípios

- Um monorepo versiona apps, API, bibliotecas e infraestrutura local.
- A primeira implantação da API será um monólito modular NestJS, com fronteiras explícitas e uma autoridade transacional no PostgreSQL.
- Apps chamam a API. Nenhum app, site, painel ou worker acessa tabelas de domínio diretamente.
- PostgreSQL é a fonte de verdade transacional. Redis mantém estado temporário e filas; falhas ou limpeza de cache não podem apagar fatos de negócio.
- Pacotes compartilhados têm escopo pequeno e dependências de domínio apontam para dentro.
- Localização e informações financeiras recebem controles de acesso, retenção e auditoria próprios.

## Visão de componentes

    Mobile Expo / React Native ─┐
    Painel Next.js ──────────────┼── HTTPS REST /v1 ──> API NestJS modular ──> PostgreSQL 18 + PostGIS
    Site Next.js ────────────────┘                           │                         ▲
                                                            ├── outbox / jobs ──> Redis + BullMQ
                                                            ├── WebSocket ──────> Mobile
                                                            └── workers ─────────────────┘

    Pacotes TS compartilhados: validação, schemas de contrato, cliente tipado,
    design system e núcleo financeiro sem I/O.

Redis pub/sub pode distribuir eventos efêmeros entre instâncias WebSocket. O fluxo confiável de trabalho usa outbox e BullMQ; o PostgreSQL continua sendo a referência dos estados de negócio.

## Limites dos módulos

O backend começa como um único deploy com módulos internos. Os nomes abaixo são fronteiras de domínio, não serviços independentes:

- **Identity and Access:** contas, sessões, papéis, permissões e escopos.
- **People and Fleet:** perfil do motorista, verificação, veículos e vínculo com usuário.
- **Service Areas:** áreas operacionais e configuração geográfica.
- **Trips and Dispatch:** solicitações, atribuição, ciclo de estados e eventos da viagem.
- **Location:** presença atual, atualizações da viagem, busca geoespacial e política de retenção.
- **Pricing:** cotação e snapshot de regras aplicadas à viagem.
- **Financial Ledger:** contas, transações e lançamentos contábeis; sem integração financeira nesta fase.
- **Notifications:** comandos assíncronos de envio por adaptadores a definir posteriormente.
- **Administration and Audit:** ações privilegiadas, consultas administrativas e trilha de auditoria.

Cada módulo possui regras e interfaces próprias. Dependências circulares e gravações diretas nas tabelas de outro módulo devem ser evitadas; eventos internos e serviços de aplicação fazem a coordenação.

## Comunicação entre módulos e clientes

- REST JSON versionada em /v1 para comandos e leituras duráveis. Contratos terão documentação OpenAPI.
- packages/validation contém validações compartilháveis nos limites de entrada; packages/api-client contém o cliente tipado gerado do contrato publicado.
- WebSocket autenticado fornece eventos de baixa latência para a viagem ativa. Depois de reconectar, o cliente recupera o snapshot por REST usando cursor/versão de evento.
- O painel Next.js chama a mesma API, com autorização administrativa explícita. Não usa credenciais ou conexão SQL.
- Workers recebem identificadores e payloads mínimos. A leitura do domínio e a autorização acontecem no backend.

## Autenticação e autorização

- Fluxo de identidade ainda será escolhido; não há provedor externo configurado. Se OIDC for adotado, o app móvel usa Authorization Code com PKCE e não contém client secret.
- A proposta é access token curto, refresh token opaco rotativo com verificador armazenado no servidor e revogação por sessão/dispositivo.
- No app móvel, tokens persistentes ficam em armazenamento seguro nativo. Na web, sessão em cookie Secure, HttpOnly e SameSite com proteção CSRF.
- Painel exige MFA e sessão de curta duração. Operações administrativas de risco exigem confirmação adicional.
- RBAC define capacidades amplas; toda leitura ou escrita verifica também vínculo com o recurso, cidade/área e estado da viagem. A autorização é negada por padrão.

## Banco de dados e localização

- PostgreSQL 18 fornece transações, chaves estrangeiras, unicidade e integridade.
- PostGIS 3.7 modela pontos como geography(Point, 4326) e áreas como geometry(MultiPolygon, 4326). Índices GiST são usados para proximidade e contenção.
- A presença corrente pode ter uma linha por motorista. Posições detalhadas de viagem são minimizadas, isoladas por viagem e sujeitas a retenção curta e aprovada.
- Redis GEO pode ser um índice de busca efêmero para candidatos; o registro atual no PostgreSQL continua sendo referência e o cache pode ser reconstruído.
- Mudanças no estado da viagem são acompanhadas por trip_events append-only com sequência para auditoria e recuperação.

## Tempo real e filas

- O ciclo de vida da viagem é persistido antes de publicar evento ao cliente.
- Uma outbox é gravada na mesma transação da mudança de domínio. Um worker publica tarefas em BullMQ e marca o evento; o consumidor é idempotente.
- Jobs têm chave de deduplicação, tentativas limitadas, backoff, timeout e destino para falhas permanentes. Monitoramento de fila é operacional.
- Redis pub/sub pode distribuir eventos WebSocket entre instâncias, mas não substitui a outbox nem o estado do PostgreSQL.
- Localização tolera atualizações repetidas e fora de ordem por sequência/timestamp; o cliente nunca trata uma mensagem perdida como fonte exclusiva do estado.

## Financeiro

- packages/financial-core é TypeScript puro e não depende de rede, banco ou framework.
- Cada operação contabilizada gera uma transação com pelo menos dois lançamentos; débitos e créditos são iguais por moeda antes de publicar.
- Valores são inteiros na unidade mínima da moeda, não ponto flutuante. Lançamentos publicados são imutáveis.
- Correções usam novas transações de reversão ligadas à original. Uma projeção de saldo é recalculável a partir dos lançamentos.
- Operações financeiras usam idempotency key, transação atômica e controles de concorrência. Provedores, pagamentos e dados de cartão estão fora da Fase 0.

## Segurança e privacidade

- OWASP ASVS 5.0 orienta controles web e da API; OWASP API Security Top 10 2023 orienta revisão de endpoints; OWASP MASVS/MASTG orienta a aplicação móvel.
- API valida schemas com allow-list, limita tentativas e tamanhos, registra auditoria sem segredos e exige HTTPS.
- Segredos são injetados por ambiente/secret manager fora do repositório; dados em trânsito usam TLS e dados persistidos usam criptografia gerenciada.
- Localização exata é tratada como dado pessoal de alto impacto operacional: acesso mínimo, uso limitado ao serviço, retenção curta e observabilidade sem coordenadas.
- O plano técnico de LGPD inclui inventário de tratamento, base legal definida com assessoria, atendimento aos direitos do titular, gestão de operadores e resposta a incidentes.

## Infraestrutura e evolução

- Compose local contém somente PostGIS e Redis, com portas de loopback e volumes de desenvolvimento.
- Produção ainda não tem provedor selecionado. Ambientes devem ser isolados, secretos separados, imagens pinadas, acesso à base restrito e backups criptografados.
- CI futuro executa verificação de estrutura, lint, typecheck, Jest/Supertest, Playwright e Maestro nas plataformas compatíveis.
- O monólito modular pode ser separado apenas quando houver gargalo, escala ou responsabilidade operacional concreta que justifique custo de rede e consistência distribuída.
