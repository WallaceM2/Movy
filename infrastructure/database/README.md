# Banco de dados

O schema inicial está em `services/api/src/database/migrations/` e descrito em [docs/data-model.md](../../docs/data-model.md). A migration habilita PostGIS e cria identidade, auditoria, localização corrente, áreas de serviço, ledger e tabelas de idempotência.

O último estado de banco informado antes do Ciclo 02D tinha duas migrations versionadas aplicadas em `movy_test`; a migration Passenger ainda estava pendente e `public.user_profiles.updated_at` ainda não existia. Esse estado não foi consultado nem alterado neste ciclo. As suítes de integração agora exigem, sem escrever no banco, que o histórico seja exatamente igual às migrations registradas no código, sem pendências. Quando a migration Passenger estiver registrada, ela também deve estar aplicada e a coluna correspondente presente. Uma tabela `public.migrations` ausente, histórico inesperado ou schema divergente bloqueia o teste; nenhuma migration é aplicada automaticamente.

O comando `migration:run:passenger-test` só pode ser usado com o alvo local validado, duas migrations anteriores exatamente na ordem esperada, Passenger como única pendência, `public.user_profiles` presente e `updated_at` ausente. O comando exige `MOVY_MIGRATION_LOCK_TIMEOUT` não zero, finito e explicitamente revisado pelo operador. A alteração de schema e o registro de histórico são transacionais. Não use esses comandos contra banco de produção ou dados de terceiros.

`synchronize` e `migrationsRun` permanecem desativados na aplicação. O relatório de estado das migrations usa consultas somente leitura. A migration inicial é forward-only; futuras correções aplicadas devem ser migrations compensatórias revisadas. Não executar downgrade automático.

Antes de produção, separar owner/migrator do runtime, conceder privilégio mínimo e revisar migrations em ambiente restaurado. Testar backup, PITR e restore antes de declarar prontidão operacional.
