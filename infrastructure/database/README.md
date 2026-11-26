# Banco de dados

O schema inicial está em `services/api/src/database/migrations/` e descrito em [docs/data-model.md](../../docs/data-model.md). A migration habilita PostGIS e cria identidade, auditoria, localização corrente, áreas de serviço, ledger e tabelas de idempotência.

No ambiente local validado, `movy_dev` e `movy_test` foram criados no PostgreSQL do Compose e têm PostGIS 3.7.0 e duas migrations versionadas registradas. A migration mais recente adiciona o controle de reconciliação da outbox e seu índice parcial. Os testes de integração reaplicam migrations com segurança, verificam ausência de migrations pendentes e confirmam rollback de uma migration sintética que falha. Use os comandos abaixo somente contra uma base MOVY de desenvolvimento/teste, nunca contra base com dados de terceiros.

`synchronize` permanece desativado. A migration inicial é forward-only; futuras correções aplicadas devem ser migrations compensatórias revisadas. Não executar downgrade automático.

Antes de produção, separar owner/migrator do runtime, conceder privilégio mínimo e revisar migrations em ambiente restaurado. Testar backup, PITR e restore antes de declarar prontidão operacional.
