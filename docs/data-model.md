# Modelo de dados da Fase 1

O schema abaixo é criado por migrations versionadas do backend. A migration inicial cria os domínios-base e a migration de reconciliação adiciona o controle de verificação dos jobs outbox. As tabelas de viagens, veículos, pagamentos e perfis operacionais detalhados ainda não existem. A migration inicial ativa PostGIS; a API usa `synchronize: false` e alterações futuras devem ser novas migrations versionadas.

## Entidades e relações implantadas

| Entidade | Relações e integridade |
| --- | --- |
| `users` | UUID; e-mail normalizado em minúsculas pela aplicação; índice único em `lower(email)`; hash Argon2id; estado pending/active/disabled. |
| `user_profiles` | Relação 1:1 com usuário; tipos passenger/driver/operator; sem documentos ou dados pessoais extras. |
| `roles`, `permissions` | Catálogo de papéis/permissões; migration cria passenger, driver, operator, support_agent e platform_admin com grants mínimos, sem conceder papel a usuário. Entidades refletem `created_at` de roles. |
| `user_roles`, `role_permissions` | Relações N:N com chaves primárias compostas e FKs; papel inativo não concede permissões. |
| `auth_sessions` | Uma sessão associada a usuário, com família, expiração, revogação e hash HMAC opcional do IP; não armazena o IP bruto. |
| `refresh_tokens` | FK da sessão; hash SHA-256 único; expiração, consumo e revogação; tokens em texto claro nunca persistidos. |
| `audit_events` | Ator UUID sem FK para preservar trilha, tipo de evento, recurso, request ID, origem e metadata JSONB limitada a objeto. Trigger rejeita UPDATE/DELETE. |
| `user_locations` | Uma última posição por usuário em `geography(Point,4326)`, accuracy, instante e `updated_at`; índice GiST. Não há histórico nem dados sem consentimento. |
| `service_areas` | Município/UF e limite `geometry(MultiPolygon,4326)`; GiST, validação ST_IsValid, `created_at` e desativado por padrão. Nenhum polígono fictício foi inserido. |
| `currencies` | Código uppercase de três letras, unidade mínima e estado ativo; BRL com duas casas mínimas é a única moeda inicial. FKs impedem moedas não cadastradas e a escala fica imutável quando referenciada pelo ledger. |
| `ledger_accounts` | Código, nome, tipo contábil, moeda referenciada, pai opcional, ativo e `created_at`; moeda de conta não pode divergir de lançamentos publicados. |
| `ledger_transactions` | Chave idempotente única, moeda, estado draft/posted, descrição opcional e uma reversão por original. Publicado é imutável. |
| `ledger_entries` | Conta, lado debit/credit e BIGINT positivo em unidade mínima; FKs restritivas, moeda alinhada e soma balanceada por trigger diferível antes do commit. |
| `outbox_events` | Evento com `event_key` idempotente e payload JSONB imutável; timestamps de disponibilidade, enqueue, última verificação da fila, processamento e dead-letter; tentativas e lease de relay. |
| `processed_queue_events` | PK composta por evento e consumer; escrita na mesma transação do efeito para deduplicar entregas BullMQ. |
| `processed_queue_jobs` | Chave composta por job/idempotency key e consumer; garante execução do trabalho transacional uma vez. |

## Índices criados

- `users`: único em `lower(email)`.
- `user_roles`: índice por role; PK composta por user/role. `role_permissions`: PK composta por role/permission.
- `auth_sessions`: índice parcial por usuário/expiração para sessões não revogadas.
- `refresh_tokens`: hash único e índice por sessão.
- `audit_events`: timestamp descendente e ator/timestamp.
- `user_locations.location` e `service_areas.boundary`: GiST; localização também indexa captured_at; service area indexa active parcial.
- `ledger_accounts`: code único e parent; `ledger_transactions`: idempotency key única, status/created_at e reversal_of único/parcial.
- `ledger_entries`: transaction_id e account_id/transaction_id.
- `outbox_events`: `event_key` única; índice parcial por disponibilidade/created/id para eventos ainda não enviados; índice parcial pela última verificação para reconciliar eventos enfileirados ainda não processados/dead-letter.
- `processed_queue_events` e `processed_queue_jobs`: chaves primárias compostas usadas como barreira idempotente.

## Garantias do ledger

- Um lançamento é uma linha com moeda da transação e valor positivo `BIGINT`; valores decimais ou ponto flutuante não são aceitos.
- A transação só pode ser marcada `posted` se tiver ao menos dois lançamentos, total debit = total credit, moeda cadastrada/ativa igual em todas as contas e contas ativas.
- A validação é um constraint trigger PostgreSQL `DEFERRABLE INITIALLY DEFERRED`, portanto verifica o estado final no commit.
- Na validação de publicação, o banco bloqueia a moeda ativa e as contas referenciadas em ordem determinística com `FOR SHARE`; criação/alteração de lançamento também protege a leitura da moeda da conta. Isso serializa a publicação com mudanças simultâneas de classificação. O teste concorrente está preparado, mas depende do PostgreSQL real.
- UPDATE/DELETE de transação publicada e INSERT/UPDATE/DELETE de suas linhas são recusados. Nome, código, tipo, moeda e conta pai de uma conta referenciada por lançamento publicado também ficam imutáveis; a conta pode ser inativada para novos lançamentos.
- Reversão aponta a transação original, é única, deve referenciar original postada na mesma moeda e espelhar exatamente valores/contas com lados opostos.
- Valores inteiros `amount_minor` usam o expoente `currencies.minor_unit`; alterar unidade mínima com contas ou transações referenciando a moeda é recusado pelo banco.
- Chave idempotente é única. Repetição de comando não pode publicar uma segunda operação.
- Scheduler persiste o evento de expiração de sessão em transação PostgreSQL. Relay reivindica com lease e `SKIP LOCKED`, publica com BullMQ `jobId=eventId`, usa backoff e marca dead-letter após o limite configurado.
- A migration de reconciliação adiciona `queue_checked_at`. Para evento enfileirado sem conclusão, o relay consulta o ID estável a cada cinco minutos e re-enfileira só se o job estiver ausente; estado failed terminal marca dead-letter no PostgreSQL sem alterar o job Redis. Jobs existentes são apenas consultados.
- Consumidor busca o evento por ID no banco; não confia em payload enviado pela fila. A chave composta `(event_id, consumer_name)`, efeitos, auditoria e `processed_at` confirmam ou revertem juntos.
- Chave, tipo, payload e `created_at` não podem ser alterados; outbox não pode ser excluído. Atualizações de entrega e tentativas são limitadas por trigger.
- Migration e testes do schema não criam contas financeiras reais, saldo, tarifas, cobrança ou integração externa. Ainda não existe serviço de posting.
- Schema migration é forward-only. Corrigir schema aplicado requer migration compensatória revisada; não executar downgrade destrutivo.

## Limites transacionais e exclusões

Operações de sessão e auditoria são gravadas na mesma transação PostgreSQL. O worker registra a chave idempotente e altera sessões/tokens expirados/auditoria na mesma transação; falha reverte ambos, permitindo retry.

Usuários são desativados em vez de removidos por fluxo normal. FKs de perfil/sessão/localização permitem cascade apenas no ciclo de identidade; ledger usa RESTRICT; auditoria mantém actor UUID sem cascade. Definir política de retenção e anonimização com privacidade antes de produção.

## Papéis e migrações

- PostGIS é habilitado em migration; a imagem Docker não é tratada como aplicação de schema.
- Desenvolvimento usa um usuário local do Compose. Produção deve separar owner/migrator e runtime, com credenciais distintas e privilégio mínimo.
- `DATABASE_URL`, `DATABASE_SSL`, pool e segredo permanecem em ambiente local/secret manager, fora de Git.
- Backup, PITR, restauração, RPO e RTO não foram configurados; são pendências de produção.
