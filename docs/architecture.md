# Arquitetura da MOVY

## Princípios

- Um monorepo versiona apps, API, pacotes, infraestrutura e documentação.
- API inicial é um monólito modular NestJS/TypeScript; PostgreSQL é autoridade transacional.
- Clientes chamam a API; nenhum painel, site ou worker acessa tabelas de domínio por conta própria.
- Redis mantém rate limits e filas. Perder/cachear Redis não pode apagar fatos do domínio.
- Segredos chegam por ambiente/secret manager; nenhum segredo real entra em Git ou bundle.
- Localização, identidade, auditoria e financeiro recebem fronteiras e retenção específicas.

## Componentes

```text
Mobile Expo/React Native ─┐
Painel Next.js ────────────┼── HTTPS REST /api/v1 ──> NestJS modular ──> PostgreSQL 18 + PostGIS 3.7
Site Next.js ──────────────┘                              │                      ▲
                                                         ├── Redis 8.2 + BullMQ 6
                                                         └── Worker de expiração de sessão

Pacotes TypeScript: shared, validation, api-client, design-system, config, financial-core
```

Apps web/mobile existem como esqueletos sem telas e sem dependências instaladas. Nesta fase não há WebSocket, provider externo, pagamento nem fluxo de viagem.

## Módulos backend

### Ativos na Fase 1

- **Configuration:** Joi valida ambiente antes do bootstrap; configuração inválida encerra inicialização.
- **Health:** `/api/v1/health/live` mede processo; `/ready` verifica PostgreSQL e Redis sem revelar detalhes da falha.
- **Identity and Access:** usuários, perfis, papéis/permissões, Argon2id, sessões JWT/refresh, limitação distribuída por Redis e guards.
- **Audit:** grava eventos na mesma transação da ação; trigger do banco impede UPDATE/DELETE.
- **Queues/Outbox:** evento de expiração de sessão é criado no PostgreSQL; relay com leases e `FOR UPDATE SKIP LOCKED` entrega à BullMQ com job ID estável. Consumidor grava idempotência, efeitos e conclusão numa transação; falhas têm retry limitado e dead-letter persistido.
- **Ledger foundation:** entidades, migration e validação pura; sem endpoint de posting, movimento ou regra comercial.
- **Database:** entidades TypeORM e migrations PostgreSQL/PostGIS; `synchronize:false` em todos os ambientes.

### Próximos domínios, ainda inexistentes

People/Fleet, Service Areas em operação, Trips/Dispatch, localização em tempo real, Pricing, Notifications e Administration. Estes nomes indicam fronteiras candidatas, não funcionalidades já disponíveis.

## Comunicação e contratos

- REST JSON usa URI versioning `/api/v1`; Swagger está em `/api/docs` fora de produção. Em produção é sempre desabilitado e `SWAGGER_ENABLED=true` é rejeitado.
- Global ValidationPipe transforma DTO, permite apenas campos declarados e rejeita extras.
- Erros têm formato comum com request ID; exceções internas retornam mensagem genérica e log estruturado.
- Pino gera logs JSON com redaction de Authorization, cookie, senha, refresh token, URL e query; o filtro 5xx só registra contexto e códigos de erro validados, sem serializar exceções de driver.
- API e CLI de migrations exigem `NODE_ENV` explícito. Em produção, TLS em PostgreSQL e Redis é obrigatório; a API também exige senha Redis com pelo menos 32 caracteres. CORS aceita apenas origens HTTPS em produção. HTTP é limitado a loopback em desenvolvimento/teste.
- Admin e site chamarão a mesma API. Não usar conexão direta ao banco nem credenciais de banco no browser.
- WebSocket autenticado poderá ser introduzido quando houver eventos de viagem e regra de recuperação/replay aprovada.

## Autenticação e autorização

- Login atual usa e-mail e senha; não há cadastro público, recuperação, OIDC ou MFA.
- Argon2id produz hash de senha. Access JWT curto contém subject e session ID; cada chamada protegida verifica sessão/usuário ativos no PostgreSQL.
- Refresh token opaco de 256 bits é armazenado como SHA-256, rotacionado em cada uso e revogável. Reutilização ou conta inativa revoga a sessão.
- Rate limit Redis usa HMAC de IP e e-mail; limites por IP e identidade impedem tentativas excessivas sem colocar identificadores brutos nas chaves.
- **Ciclo 01 da Fase 2:** quatro guards globais `APP_GUARD` executam política explícita do handler, autenticação JWT/sessão, RBAC e autorização contextual, nesta ordem. A ausência ou ambiguidade de política method-only nega a requisição.
- `@PublicRoute()`, `@AuthenticatedRoute()`, `@RequirePermissions(...)` e `@RequireResourceAccess(...)` declaram políticas por método. A autorização por recurso consulta resolver server-side registrado e compara ownership, vínculo ou escopos com a identidade autenticada; papel administrativo não é bypass.
- Os resolvers de domínio ainda não são implementados. Cada serviço de domínio deverá revalidar ownership/escopo dentro da transação da operação para evitar TOCTOU.
- Token de cliente móvel deve ser guardado em Keychain/Keystore. Aplicação web futura deve usar BFF/cookie HttpOnly e nunca localStorage.

## PostgreSQL, PostGIS e transações

- TypeORM 1.1.3 acessa PostgreSQL 18; PostGIS 3.7 habilitado por migration.
- Migrations versionadas criam identidade, RBAC, sessões, audit events, user location corrente, service areas, schema de ledger, outbox, tabelas de idempotência e reconciliação da fila.
- Índices únicos, FKs, CHECK, GiST e triggers cobrem integridade espacial, audit append-only e ledger.
- Operações que mudam identidade/sessão e sua auditoria compartilham uma transação TypeORM.
- Migration é forward-only; mudanças aplicadas requerem compensação revisada. Não executar `synchronize` ou downgrade destrutivo.
- Produção precisa separar runtime DB role e migrator/owner; Compose local usa credenciais locais definidas pelo operador, portas loopback e volumes de desenvolvimento.

## Localização

- Schema inclui `user_locations.location geography(Point,4326)` e `service_areas.boundary geometry(MultiPolygon,4326)`, ambos com GiST.
- Não existem histórico de viagem, busca por proximidade ou dados reais. O limite de serviço está inativo sem geometria aprovada.
- Uso futuro precisa de consentimento/finalidade, minimização, controle de acesso e retenção definidos; coordenadas não entram em logs ou payloads desnecessários.

## Tempo real, filas e outbox

- BullMQ usa Redis para trabalhos não transacionais; retry padrão é cinco tentativas com exponential backoff de 1s, resultados retidos de forma limitada.
- A cada cinco minutos, o scheduler insere `auth.sessions.expire.v1` numa transação; chave única por bucket impede duplicação entre instâncias.
- O relay reivindica lotes com lease e `SKIP LOCKED`, publica no BullMQ com ID igual ao evento e registra tentativas/backoff/dead-letter no PostgreSQL. Queda entre o publish e o ACK pode redeliver, então o consumidor é idempotente.
- Eventos enfileirados que ainda não foram processados são reconciliados a cada cinco minutos: o relay confere o job ID estável, preserva jobs existentes e re-enfileira somente quando não encontra o job. `queue_checked_at` e índice parcial mantêm a consulta limitada; jobs em falha terminal são refletidos como dead-letter no PostgreSQL.
- Consumidor busca o evento por ID no banco; não confia em payload enviado pela fila. A chave composta de `processed_queue_events`, revogação/auditoria e `processed_at` são confirmados ou revertidos juntos. BullMQ tenta novamente até cinco vezes.
- Identidade e payload do evento são imutáveis; falha terminal fica registrada. Ainda não há produtores de eventos de viagem ou financeiros.
- Em `NODE_ENV=test`, workers e scheduler de background não são carregados junto com a API; testes de filas usam nomes próprios e o prefixo BullMQ de teste `movy-test`. A suíte completa verifica as contagens da fila compartilhada com comandos Redis somente de leitura.
- A reconciliação cobre job ausente, mas não substitui AOF, backup e monitoramento. Falhas de fila devem ter alerta e procedimento supervisionado antes de produção.
- Eventos de viagem futuros devem ser persistidos com o estado antes da entrega ao cliente; Redis Pub/Sub/WebSocket será transporte efêmero e PostgreSQL seguirá como fonte de verdade.

## Financeiro

- `ledger_accounts`, `ledger_transactions` e `ledger_entries` representam plano de contas e partidas dobradas.
- Unidade monetária usa BIGINT positivo, moeda cadastrada de três letras com escala mínima definida e saldo equilibrado por transação/moeda; BRL é a única moeda inicial.
- Chave idempotente é única; uma reversão por original deve usar mesma moeda e lados opostos.
- Constraint triggers diferíveis validam balanço no commit; triggers impedem alteração/exclusão de lançamento publicado.
- Não há posting service, tabela de saldo ou provedor financeiro. Nenhum movimento real pode ocorrer nesta fundação.

## Segurança, implantação e evolução

- OWASP ASVS 5.0 e API Security Top 10 orientam API; LGPD orienta finalidade, acesso e retenção.
- `.env` e `infrastructure/.env.local` são ignorados pelo Git; os templates acompanhados pelo repositório deixam os valores secretos vazios.
- Compose define apenas PostgreSQL/PostGIS e Redis, publicados no loopback com volumes persistentes. Health checks, conectividade, migrations, testes de integração e preservação de dados foram verificados localmente.
- Workflow CI executa verificação de estrutura, instalação congelada, auditoria de produção e completa, lint, typecheck, build, testes locais e integração real. A execução no GitHub continua pendente até autorização para push.
- Backups, PITR, chaveamento, observabilidade de produção, região e RPO/RTO permanecem decisões operacionais.
- Separar serviços só quando escala, disponibilidade ou responsabilidade justificarem a complexidade distribuída.
