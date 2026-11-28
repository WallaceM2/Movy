# Fase 2 — Ciclo 02D: isolamento Outbox e proteção de migrations

## Escopo e estado da execução

Este ciclo corrige o isolamento da Outbox e introduz precondições fail-closed para migrations e suítes de integração. Não executamos migration, teste de integração, conexão a PostgreSQL/Redis, comando Docker, nem operação de limpeza. Nenhum banco, container, volume, fila ou dado externo foi alterado.

## Outbox

- `OutboxRelayService.pollOnce()` continua fazendo polling global quando chamado sem opções, como ocorre no worker de produção.
- Em `NODE_ENV=test`, o método aceita uma lista explícita de UUIDs. A query de claim restringe seleção por `id = ANY(...)`; IDs são normalizados, deduplicados e validados.
- Polls sobrepostos só compartilham a promessa se tiverem o mesmo escopo; escopos diferentes falham sem processar o lote de outro cenário.
- O polling automático do relay é desabilitado em processo de teste. As suítes que precisam validar o relay chamam `pollOnce({ eventIds })` usando IDs criados no próprio cenário.
- A idempotência continua baseada no ID estável do evento e no `jobId` BullMQ. Nenhuma limpeza global foi introduzida.
- A suíte Outbox adiciona evento anterior de outro tipo e verifica que seus campos de claim/publicação/processamento continuam nulos e que não há job com seu ID.

## Proteção das migrations

As suítes `app`, `auth.service`, `database` e `outbox` primeiro validam a configuração do DataSource antes de conectar: tipo PostgreSQL, URL idêntica ao alvo validado, nenhuma sobrescrita de host/porta/usuário/banco, sem `extra` que altere a conexão, schema `public`, tabela padrão `migrations`, SSL explicitamente desligado, `migrationsRun: false` e `synchronize: false`. Depois de conectar, `assertPassengerTestDatabaseReady()` confirma no servidor role `movy_test`, database `movy_test` e schema `public`; lê `public.migrations` só depois de confirmar sua existência; e compara o histórico com todas as migrations que o código efetivamente registra. A sequência base já publicada é:

1. `InitialPlatformFoundation1795564800000`
2. `OutboxQueueReconciliation1795651200000`
3. Quando registrado: `PassengerProfileUpdatedAt1795737600000`

As migrations registradas devem estar aplicadas, na ordem esperada, sem extras. Se Passenger estiver registrado, sua migration precisa estar aplicada e a coluna deve existir. Se a migration ainda não estiver registrada, a coluna também deve estar ausente. A tabela de histórico ausente, uma migration pendente ou desconhecida, registry incompleto/duplicado/fora de ordem, URL divergente ou schema inconsistente bloqueia a suíte. O guard não tenta corrigir o banco. O teste de rollback em `database.integration.spec.ts` permanece uma migration sintética deliberadamente falha, isolada em transação e executada apenas pela suíte de integração autorizada; não foi executado neste ciclo.

O comando futuro `pnpm --filter @movy/api migration:run:passenger-test` valida o destino explícito e a identidade retornada pelo servidor. Em uma única transação, adquire advisory lock sem espera, exige a tabela `public.migrations`, registry contendo a migration Passenger, exatamente as duas migrations anteriores aplicadas, Passenger como única migration pendente, `public.user_profiles` presente e `updated_at` ausente. Se Passenger não estiver registrado no código, ou qualquer outro estado divergir, o runner falha antes de executar DDL. Ele também bloqueia se os metadados TypeORM indicarem DDL auxiliar implícito fora da migration revisada. Depois da aplicação permitida, verifica que somente a migration Passenger foi registrada. Qualquer falha faz rollback.

Para limitar esperas por locks, o runner exige `MOVY_MIGRATION_LOCK_TIMEOUT` fornecido pelo operador como intervalo PostgreSQL finito e diferente de zero. O projeto não escolhe um tempo arbitrário; o valor deve ser revisado para a operação autorizada. `lock_timeout` é aplicado localmente à transação. Nenhum comando de migration foi executado.

`migration:show:passenger-test` agora lê diretamente o catálogo e o histórico existentes. Ele não usa `DataSource.showMigrations()`, pois no TypeORM 1.1.3 esse método pode criar a tabela de migrations quando ela não existe.

## Validações executadas neste ciclo

- Testes unitários isolados: 2 suítes, 18 testes aprovados (`migration-safety.spec.ts` e `outbox-relay.service.spec.ts`).
- Testes do preflight de configuração de integração: 5 aprovados, sem abrir sockets.
- Typecheck da API: aprovado.
- Build da API: aprovado.
- Lint da API: aprovado.
- Verificação estrutural do monorepo: aprovada, 10 workspaces.
- `git diff --check`: aprovado; avisos de normalização CRLF/LF referem-se a documentos preexistentes fora do staging deste ciclo.

A tentativa inicial de Jest sem o modo ESM não carregou os módulos e executou zero testes; a execução posterior com o comando Node ESM do workspace passou. Nenhuma falha final permanece nas verificações listadas.

## Limites de execução neste ciclo

**Permitidos neste ciclo:** apenas testes unitários sem serviços externos, junto a typecheck, build/lint e verificações estáticas do diff, se executados e reportados individualmente.

**Proibidos neste ciclo:** `test:integration`, `migration:run`, `migration:run:passenger-test`, `migration:revert`, qualquer conexão PostgreSQL/Redis, Docker, migrations, limpeza de dados e execução de suítes que acessem serviços externos.

Nenhum teste de integração, migration, acesso a serviços, build de containers ou operação de infraestrutura foi executado. Nenhum resultado histórico é apresentado como se tivesse sido repetido.
