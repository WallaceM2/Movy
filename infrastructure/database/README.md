# Banco de dados

O modelo inicial está documentado em [docs/data-model.md](../../docs/data-model.md). Nenhum banco foi inicializado e nenhuma migração foi aplicada nesta fase.

As primeiras migrações devem ser versionadas e reversíveis quando possível, habilitar PostGIS explicitamente e separar o papel de migração do papel de runtime. Migrações de produção devem passar por revisão e verificação em cópia restaurada antes de aplicação.
