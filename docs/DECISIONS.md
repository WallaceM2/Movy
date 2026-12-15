# Decisões técnicas

Registro arquitetural inicial. Alterações futuras devem preservar contexto, data e consequências.

| ID | Decisão | Motivo e consequência |
| --- | --- | --- |
| ADR-0001 | pnpm 11 e Turborepo no monorepo | Mantêm lockfile e scripts coordenados. `pnpm-workspace.yaml` contém settings do pnpm 11 e lista explícita de scripts de instalação permitidos. |
| ADR-0002 | API NestJS como monólito modular | Um deploy e uma fronteira transacional enquanto produto e operação amadurecem; extração de serviços depende de evidência de escala/autonomia. |
| ADR-0003 | Next.js separado para painel e site | Ciclos e controles de acesso distintos; ambos consomem a API e nunca acessam banco diretamente. |
| ADR-0004 | Apps web/mobile continuam apenas como esqueleto nesta fase | A Fase 1 aprovada trata da fundação backend; não criar telas ou fluxos simulados. SDK Expo e Next.js serão fixados quando suas fases começarem. |
| ADR-0005 | PostgreSQL 18 com PostGIS 3.7 | Dados transacionais e consultas geoespaciais no mesmo sistema; imagem local usa `postgis/postgis:18-3.7`. |
| ADR-0006 | Redis 8.2 e BullMQ 6 | Redis é cache/fila, não fonte de verdade. BullMQ 6 aceita Redis 6.2+ e possui integração Nest compatível com Nest 12. |
| ADR-0007 | Outbox PostgreSQL → BullMQ para trabalho transacional | Scheduler grava expiração de sessões no outbox; relay usa leases/`SKIP LOCKED`, IDs estáveis, retry limitado e dead-letter persistido. Consumidor consulta o evento no banco e grava dedupe, trabalho e `processed_at` numa transação. Eventos de viagem/financeiro aguardam produtores próprios. |
| ADR-0008 | Ledger imutável de partidas dobradas no PostgreSQL | Entradas BIGINT positivas na unidade mínima catalogada, moedas por FK (BRL inicial), chave idempotente, reversão única, balanceamento diferível e triggers de imutabilidade. A validação final obtém locks `FOR SHARE` determinísticos em moeda/contas para serializar publicação contra alteração concorrente da classificação. Não existe serviço/endpoint de posting nem movimentação real. |
| ADR-0009 | PostGIS como referência espacial | `geography(Point,4326)`, `geometry(MultiPolygon,4326)` e GiST. Localização corrente não é preenchida com dados fictícios. |
| ADR-0010 | REST versionada para comandos e leituras; real-time adiado | `/api/v1` e OpenAPI estão disponíveis; WebSocket só será introduzido quando houver estado de viagem e contrato de evento aprovados. |
| ADR-0011 | Pacotes compartilhados com fronteiras claras | `validation` manterá schemas; `api-client` poderá ser gerado do OpenAPI; `shared` não terá dependência de domínio. Os outros apps ainda não consomem esses pacotes. |
| ADR-0012 | Sem credenciais reais ou provedores financeiros | Nenhum segredo real, pagamento, mensagem ou publicação externa foi configurado. |
| ADR-0013 | TypeORM 1.1.3 com migrations versionadas | TypeORM suporta PostgreSQL/PostGIS; `synchronize:false`; migrations são transacionais e forward-only. Reversões de schema exigem migration compensatória revisada. |
| ADR-0014 | Sessões locais próprias sem provedor externo | Senhas Argon2id; access JWT HS256 curto; refresh opaco aleatório em hash, rotação e revogação por sessão. Login público/cadastro, recuperação, MFA e OIDC ficam pendentes. |
| ADR-0015 | NestJS 12 em ESM; Jest 30 via VM modules | NestJS 12 publica ESM; Node 24.21 atende o requisito do runtime e o piso de Node 24.9 indicado para Jest com ESM. Jest usa transform ESM e imports relativos com extensão `.js`. |
| ADR-0016 | TypeScript 5.9.3 na API | O registry consultado já publicava TypeScript 7.0.2, fora dos peers declarados do Swagger Nest 12; TypeScript 6.0 não estava disponível. A versão 5.9.3 satisfaz Nest Swagger 12 e typescript-eslint 8.74. |
| ADR-0017 | pnpm mínimo de release de 24h permanece ativo | A instalação rejeitou Nest 12.6.2 por publicação recente. Foi selecionado Nest 12.6.0, publicado em 20/11/2026; nenhum bypass de política foi configurado. |
| ADR-0018 | `nodeLinker: hoisted` e store local do workspace | O layout hoisted reduz incompatibilidades de linking entre ferramentas e sistemas operacionais; `.pnpm-store` fica no workspace e evita configuração global. Peers continuam estritos e o lockfile define a resolução. |
| ADR-0019 | Testes de integração só apontam a serviços locais isolados | Preflight exige PostgreSQL em loopback no banco `movy_test` e Redis em loopback DB 0; configuração ausente ou externa falha explicitamente. Testes unitários não mascaram integração com `describe.skip`. |
| ADR-0020 | Comandos de migration validam apenas configuração de banco | CLI de migration valida URI, SSL e pool sem exigir segredos JWT; erros de validação não ecoam valores de ambiente. |
| ADR-0021 | Swagger sempre desabilitado em produção | `/api/docs` fica disponível em desenvolvimento/teste por padrão; `SWAGGER_ENABLED=true` é rejeitado na validação de produção e o configurador mantém o endpoint fechado mesmo se receber configuração inconsistente. |
| ADR-0022 | Dev Nest executa JavaScript compilado em watch | O transpiler `tsx` não emitiu metadata de decorators exigida por alguns providers Nest e causou falha real de injeção. O script usa `tsc --watch` e Node sobre `dist`, com startup e health verificados. |
| ADR-0023 | Compose local publica serviços no loopback e preserva volumes | PostgreSQL/PostGIS e Redis usam portas locais configuráveis, binding restrito ao loopback e volumes nomeados persistentes. Isso reduz exposição e conflitos entre projetos; volumes e filas não são removidos automaticamente. |
| ADR-0024 | A API de integração não inicia workers de background | `NODE_ENV=test` omite `QueuesModule`, aplica prefixo BullMQ `movy-test` e verifica o estado das filas default/teste usando apenas leituras Redis. Isso impede scheduler/worker de consumir eventos sintéticos persistidos por outros testes. Testes dedicados exercitam outbox e workers em filas de nomes aleatórios. |
| ADR-0025 | Erros 5xx são registrados sem objeto de exceção | Objetos de erro de banco podem incluir SQL e parâmetros. A resposta 5xx é genérica; logs registram request ID, método, nome validado e SQLSTATE quando válido. URL/query também são redigidos pelo Pino para reduzir exposição acidental. |
| ADR-0026 | Migrations são a fonte de verdade do schema | Entidades TypeORM mapeiam colunas reais sem `synchronize`; testes reais verificam que cada coluna declarada existe após migrations. Índices funcionais/descendentes continuam definidos pela SQL de migration, sem metadados TypeORM incompatíveis. |
| ADR-0027 | Overrides transitivos corrigem glob/minimatch no toolchain | Auditoria completa apontou advisories moderados nos pacotes de desenvolvimento sob Jest. O workspace fixa `glob` em 14.0.2 e `minimatch` em 11.0.9; o lockfile congelado, suíte Jest e lint/build/typecheck foram validados depois da mudança. Rever/remover os overrides quando os consumidores publicarem faixas seguras compatíveis. |
| ADR-0028 | Relay reconcilia jobs BullMQ ausentes usando a outbox | `enqueued_at` confirma a tentativa de envio, mas Redis pode perder o job depois. Uma migration adiciona `queue_checked_at` e índice parcial; a cada cinco minutos, eventos enfileirados ainda não processados consultam o `jobId` estável e re-enfileiram apenas se ele não existir. Jobs presentes não são alterados; estado `failed` terminal é refletido no dead-letter PostgreSQL. O consumidor continua idempotente. |
| ADR-0029 | Configuração de produção falha sem TLS e origens HTTPS | `DATABASE_SSL` e `REDIS_TLS` precisam ser `true` em produção; a lista CORS da API rejeita wildcard, duplicatas, caminhos e origens HTTP. HTTP fica limitado a loopback local em desenvolvimento/teste. A CLI de migrations aplica a mesma exigência de `NODE_ENV` explícito e TLS PostgreSQL para impedir bypass ao executar comandos operacionais. |
| ADR-0030 | Ambiente e autenticação Redis de produção são explícitos | API e CLI rejeitam `NODE_ENV` ausente ou inválido antes de abrir conexões. Redis de produção exige senha com pelo menos 32 caracteres e TLS; autenticação gerenciada não está implementada, portanto não há fallback silencioso. Desenvolvimento/teste podem usar Redis local sem senha. Erros e logs não incluem o valor da credencial. |
| ADR-0031 | Rotas de domínio declaram autorização explicitamente (supersedida por ADR-0034) | Decisão histórica do Ciclo 07: `PermissionsGuard` era opt-in e autorização por recurso ficava para o domínio. O Ciclo 01 da Fase 2 substituiu esse comportamento por política global fail-closed e uma abstração reutilizável de autorização por recurso. |
| ADR-0032 | TLS PostgreSQL é controlado fora da URL de conexão | API e CLI usam o mesmo schema para rejeitar opções SSL/TLS reconhecidas pelo `pg-connection-string` na query de `DATABASE_URL` (incluindo nomes percent-encoded e caixa variável). As opções TLS da aplicação permanecem autoritativas e a verificação de certificados não pode ser substituída por `sslmode`, arquivos de certificado ou compatibilidade libpq na URL. Parâmetros sem relação com TLS continuam permitidos. Se um futuro provedor precisar de uma CA privada, deve ser criada uma configuração explícita e revisada; a URL não será exceção. |
| ADR-0033 | API e CLI compartilham a montagem das opções PostgreSQL | Um único construtor valida URL, modo, TLS e tamanho do pool para o DataSource Nest e a CLI de migrations. A query também rejeita escapes percentuais malformados. Testes interceptam a construção de `pg.Pool` e confirmam `rejectUnauthorized: true` sem rede; isso verifica a configuração entregue ao pool, mas não substitui handshake TLS com certificado real. |
| ADR-0034 | Políticas de autorização Nest são explícitas e fail-closed | Quatro guards globais `APP_GUARD` validam, nesta ordem, a política method-only, a sessão JWT, as permissões RBAC e o contexto do recurso. Cada handler HTTP declara exatamente uma política entre `PublicRoute`, `AuthenticatedRoute`, `RequirePermissions` e `RequireResourceAccess`; política ausente, conflitante, herdada ou em nível de controller nega. A autorização por recurso usa resolver server-side registrado e compara ownership, vínculo ou escopo; papel administrativo não é bypass. Serviços de domínio revalidam no limite transacional para evitar TOCTOU. |

## Decisões pendentes

- Cadastro, recuperação de conta, verificação de identidade, OIDC/MFA e provisionamento do primeiro administrador.
- Retenção por dado, anonimização, finalidade/base legal e processo operacional LGPD.
- Política de backup, RPO/RTO, SLOs, hospedagem, região e identidade da aplicação/runtime/migrator de banco.
- Limites do produto para perfis, áreas de serviço, viagens, localização, preços e ciclo de atendimento.
- Plano de contas, regras de posting/reversão/reconciliação e usuários/contas contábeis antes de qualquer movimento financeiro.
- Provedores de mapas, mensagens e outros serviços externos.

## Versões fixadas

- Ambiente: Node.js 24.21.0, pnpm 11.25.0; engine Node `>=24.15 <25`.
- Monorepo: Turborepo 2.11.13, TypeScript 5.9.3.
- Backend: NestJS 12.6.0, TypeORM 1.1.3, `@nestjs/typeorm` 12.0.3, `@nestjs/config` 12.1.1, Swagger 12.1.2.
- Persistência e jobs: `pg` 8.16.3, PostgreSQL 18/PostGIS 3.7, Redis 8.2, BullMQ 6.7.10 e `@nestjs/bullmq` 12.0.2.
- Segurança/logging: Argon2 0.45.2, `@nestjs/jwt` 12.0.5, Joi 18.3.2, `nestjs-pino` 5.3.2.
- Qualidade: Jest 30.5.2, ts-jest 29.4.15, Supertest 7.3.2, ESLint 10.15.0, TypeScript ESLint 8.74.0.
- Apps: Expo, React Native e Next.js permanecem sem dependências instaladas nesta fase.

As versões e peers foram conferidos em 2026-11-25; runtime de infraestrutura foi validado novamente em 2026-11-26. A cada atualização, revisar documentação/release oficial, compatibilidade Node, política de idade do pnpm e lockfile antes de instalar.

O workflow fixa `actions/checkout`, `actions/setup-node` e `pnpm/action-setup` por commit SHA. A tag assinada `pnpm/action-setup` v6.1.0 resolve para o commit `ea17c68df8912ef543352723c149a84f56e3d413`; o SHA do objeto de tag anotada não deve ser usado como commit em `uses:`.

Na auditoria de 2026-11-26, `pnpm audit` encontrou duas vulnerabilidades moderadas de disponibilidade em dependências transitivas de desenvolvimento: `glob` (<14.0.2) e `minimatch` (<11.0.1), sob o pipeline Jest. Os overrides do pnpm aplicam releases corrigidas atuais e a auditoria completa passou depois da atualização.

## Referências de compatibilidade consultadas

- [Node.js releases](https://nodejs.org/en/about/previous-releases): Node 24 aparece como LTS.
- [NestJS version compatibility](https://docs.nestjs.com/faq/versions) e [migration guide](https://docs.nestjs.com/migration-guide): Nest 12 requer Node 20.19+ ou 22.12+; Nest CLI exige um piso mais alto. Jest com pacotes Nest ESM requer Node 24.9+.
- [BullMQ quick start](https://docs.bullmq.io/quick-start): Redis 6.2+; Redis 8.2 excede esse piso.
- [Redis Open Source 8.2 release notes](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/redisos-8.2-release-notes/): a linha 8.2 recebeu patch de segurança 8.2.11 em 26/10/2026; a tag de container `redis:8.2` acompanha os patches dessa linha.
- [PostGIS latest released version](https://www.postgis.net/documentation/getting_started/install_windows/released_versions/): PostGIS 3.7.0 é release estável e o bundle PostgreSQL 18 está disponível.
- [TypeORM PostgreSQL driver](https://typeorm.io/docs/drivers/postgres/) e [release 1.1.3](https://github.com/typeorm/typeorm/releases): driver PostgreSQL suportado; PostGIS específico e triggers são criados por migration SQL revisada; TypeORM 1.1.3 foi release assinado em 12/11/2026.
- Releases oficiais das ações CI fixadas: [checkout v7.0.1](https://github.com/actions/checkout/releases/tag/v7.0.1), [setup-node v7.0.0](https://github.com/actions/setup-node/releases/tag/v7.0.0), [pnpm/action-setup v6.1.0](https://github.com/pnpm/action-setup/releases/tag/v6.1.0).
