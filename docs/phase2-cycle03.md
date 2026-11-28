# MOVY — Fase 2, Ciclo 03: Driver Profile

**Estado:** implementação e validação local concluídas. Nenhuma migration foi criada ou executada. O estado de commit, push e CI remoto é reportado após a verificação final.

## Escopo

O domínio Driver disponibiliza `GET`, `POST` e `PATCH /api/v1/drivers/me`, permitindo somente leitura, inicialização e atualização do perfil próprio. Os únicos dados aceitos são `displayName`, limitado a 120 caracteres e sem caracteres de controle. A resposta não expõe identificador da conta, e-mail, credenciais, documentos ou dados operacionais.

Este ciclo não implementa cadastro ou aprovação de motorista, documentos, veículos, disponibilidade, despacho, viagens ou ganhos.

## Modelo e decisão de conta

O schema inicial já contém `profile_kind = driver`, uma linha `user_profiles` por conta, `display_name`, o papel `driver`, e as permissões `profile:read:self` e `profile:update:self`. O perfil reutiliza esse agregado. A unicidade de `user_profiles.user_id` impede um segundo perfil ou conversão de um perfil Passenger. Por isso não é necessária nova migration para este escopo: não foram inventadas colunas, índices ou regras comerciais.

Passenger e Driver são contas distintas conforme `MOVY-PRODUCT-02A-001`. A rota requer o papel ativo `driver` e nega uma conta que também possua papel `passenger`. A atribuição de papéis e os fluxos de cadastro/aprovação continuam fora do ciclo.

## Autorização e propriedade

As rotas exigem JWT de sessão ativa, a permissão RBAC correspondente e a verificação explícita do papel Driver. A identidade proprietária vem exclusivamente de `request.user.userId`; URL, query e body não podem selecionar outro proprietário. O serviço sempre consulta pelo par identidade autenticada + `profile_kind = driver`; `POST` detecta qualquer perfil já ligado à conta e retorna conflito, sem alterar seu tipo.

As rotas `/me` não recebem ID de recurso fornecido pelo cliente, portanto não usam `RequireResourceAccess`, concebido para recursos endereçados por ID. `DriverAccessGuard` exige metadata explícita da rota e chama os guards existentes de JWT e permissões; depois valida o papel Driver. Assim, a proteção não depende de guards globais opcionais.

## Persistência e auditoria

Criação e atualização usam transação TypeORM; o evento de auditoria usa o mesmo `EntityManager`, de modo que falha ao registrar auditoria reverte a alteração do perfil. São registrados `driver.profile.created.v1` e `driver.profile.updated.v1`, com ator, recurso, request ID, origem e operação/campo. O valor de `displayName` não é copiado para metadata.

Atualização do campo existente não exige DDL. A migration `PassengerProfileUpdatedAt1795737600000` pertence ao Ciclo 02, permanece fora dos commits deste ciclo e não deve ser executada como parte do Ciclo 03.

## Validação

### Evidência do ambiente

- Docker CLI continua sem acesso ao named pipe no processo Codex. Como alternativa local não persistente, PostgreSQL e Redis foram acessados por TCP em loopback.
- PostgreSQL respondeu como `movy_test` / `movy_test` / `public`, versão 18.7. O histórico tem as duas migrations-base. `user_profiles.updated_at` ainda não existe; os dados e grants necessários ao Driver estão presentes.
- Redis respondeu `PONG`, versão 8.2.11.
- O `.env` raiz continua ausente. Para o teste integrado, as variáveis foram montadas somente na memória do processo, usando o alvo validado de `infrastructure/.env.local`; nenhum arquivo de ambiente foi criado ou alterado, e nenhum segredo foi exibido.

### Validações executadas

| Verificação | Resultado |
| --- | --- |
| Typecheck da API | Aprovado |
| Build da API | Aprovado |
| Lint da API, sem warnings | Aprovado |
| Testes unitários da API | 26 suítes, 120 testes aprovados |
| HTTP de Driver | Incluído nos testes unitários; autorização, papel, ownership, DTO e os três endpoints aprovados |
| PostgreSQL de Driver | 1 suíte/1 teste aprovado; identidade, histórico, grants, role e CRUD/auditoria verificados em transação revertida |
| `test:integration-env` | 5/5 aprovados; validação sintética e sem sockets |
| Estrutura do monorepo | Aprovada: 10 workspaces |
| Inicialização do `AppModule` | Aprovada com PostgreSQL/Redis reais; `DriverService` resolvido pelo Nest |
| `git diff --check` | Aprovado; Git emitiu apenas avisos de normalização CRLF em documentos preexistentes |

A suíte PostgreSQL de Driver verifica migrations-base ou a sequência conhecida com Passenger, sem aplicar migrations. O teste usou QueryRunner transacional e rollback; a verificação posterior encontrou zero usuário sintético do teste persistido.

O comando amplo `test:integration` não foi executado: a migration Passenger do Ciclo 02 continua pendente neste banco e outras suítes de integração exigem schema sincronizado com ela. A suíte específica de Driver passou no preflight de destino e validou somente as tabelas/colunas necessárias à funcionalidade. Não foi executada migration do Ciclo 02 nem do Ciclo 03.

## Estado Git e publicação

As alterações preexistentes rastreadas e não rastreadas foram preservadas e excluídas do escopo de staging do Ciclo 03. O ciclo cria somente arquivos do domínio Driver, este documento e o registro seletivo do módulo no `AppModule`. O resultado de commit, push e CI remoto será reportado separadamente após sua verificação; nenhuma aprovação de CI remoto é inferida pelos testes locais.

Os resultados efetivamente executados, limitações Docker/WSL, estado do banco, commits e CI devem constar no relatório final do Ciclo 03. A documentação não presume aprovação de uma validação ainda não executada.
