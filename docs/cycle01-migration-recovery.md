# Recuperação local das migrations usadas pelo harness do Ciclo 01

## Escopo

Em 15 de dezembro de 2026, foram recuperados os fontes de duas migrations da árvore Git local 55463cba1e03963eb5e168ee0ff55bd1e25f0604, sem executar migrations nem acessar qualquer banco.

| Migration | Caminho | SHA-256 do conteúdo recuperado |
| --- | --- | --- |
| PassengerProfileUpdatedAt1795737600000 | services/api/src/database/migrations/1795737600000-PassengerProfileUpdatedAt.ts | c021e3bdcebcbc9f59ba36ec51dd3d0d514641547b2643db3c179d9b1f51a6d9 |
| VehicleDocuments1795910400000 | services/api/src/database/migrations/1795910400000-VehicleDocuments.ts | 350e0eef879ba522185292f9af190134770475954662db5a9d38abb948a4fb1e |

As três refs internas de captura apontavam para essa mesma árvore. A árvore não é um commit: ela não traz autor, commit pai nem vínculo autenticável a uma publicação remota. Os hashes identificam os bytes recuperados, mas não provam quem os produziu ou se esses mesmos bytes foram aplicados a qualquer banco.

Foi localizada uma variante anterior de Vehicle Documents em objeto Git não alcançável. Ela tem 16.586 bytes, SHA-256 c6ae6e8808da5dc594df37d785f0080bb92ba34354d00d8ff128f86d7918e9d8, e difere da versão escolhida somente pela forma parentizada da expressão CASE no trigger movy_guard_vehicle_document_upload_intent. Para esta recuperação, foi escolhida a versão de 16.588 bytes que consta da árvore de captura principal; a diferença de origem permanece uma ressalva, não uma confirmação histórica de qual variante foi executada.

## Compatibilidade e sequência

A configuração TypeORM registra as migrations cronologicamente: InitialPlatformFoundation, OutboxQueueReconciliation, PassengerProfileUpdatedAt, DriverVehicles e VehicleDocuments. O teste database.constants.spec.ts protege essa ordem. Ambas as classes implementam a interface pública MigrationInterface com up(QueryRunner) e down(), compatível com a versão travada TypeORM 1.1.3.

Passenger adiciona user_profiles.updated_at, coluna esperada pelo checker e ausente da migration inicial. Vehicle Documents depende das tabelas e chaves criadas antes: users, roles, permissions, role_permissions, user_profiles e driver_vehicles. Cria catálogo, documentos, intenções e versões, resultados de scan, índices, constraints, funções e triggers. Insere apenas permissões estáticas driver:vehicle-documents:read:self e driver:vehicle-documents:write:self, e associa-as ao papel driver de modo idempotente. Nenhuma das duas migrations faz chamadas a serviços externos; seus efeitos, se executadas no futuro, são SQL enviado pelo QueryRunner ao banco configurado.

## Limites da evidência

Esta recuperação não é evidência de execução. Nenhum snapshot ou backup verificável do banco foi encontrado na worktree, nenhum histórico real foi consultado e não foi demonstrado que um banco contém somente dados sintéticos. O registro das cinco migrations no código satisfaz o contrato estático do checker, mas não comprova o histórico de qualquer banco.

Na busca registrada acima não havia snapshot offline com procedência e hash verificáveis, portanto nenhum clone de origem estava comprovado. A rota sintética documentada abaixo evita depender desse artefato e não copia nem modifica bancos compartilhados. Não se deve inferir nem inserir registros de histórico para contornar a lacuna de procedência.


## Bootstrap e migrations para um banco sintético novo

A rota operacional aprovada para um banco sintético vazio não depende de snapshot nem copia `movy_dev` ou o `movy_test` compartilhado. O diagnóstico acima sobre ausência de snapshots continua sendo o resultado histórico da busca local; o bootstrap abaixo é uma estratégia independente.

### Ordem obrigatória

1. Provisionar manualmente, em etapa autorizada separada, o container exclusivo `movy-cycle01-postgres` com imagem `postgis/postgis:18-3.7`, publicando somente `127.0.0.1:55433:5432`, e criar o banco/role `movy_test`. Não reutilizar o Compose geral `movy-local` nem seus volumes.
2. Em um processo PowerShell dedicado, fornecer somente `MOVY_CYCLE01_DATABASE_URL` e `MOVY_CYCLE01_CLONE_ID` v4, sem gravá-los em `.env`. O UUID deve ser novo para esse clone e sua origem deve ser registrada fora do banco.
3. Executar `corepack pnpm --filter @movy/api cycle01:provision:marker`. Este comando verifica primeiro o contexto Docker local e o container dedicado, depois confirma em transação que o banco está vazio, sem histórico, sem relações/funções/tipos de aplicação e sem marcador. Só então cria a tabela singleton e insere exatamente uma linha com o UUID. Não executa migrations e não escreve em `public.migrations`.
4. Executar `corepack pnpm --filter @movy/api migration:run:cycle01-synthetic`. O runner repete a comprovação Docker antes da conexão, exige o estado vazio exceto pelo marcador exato, valida sua estrutura/UUID, executa somente as cinco migrations em ordem e deixa o marcador intacto.
5. O operador pode repetir os comandos Docker somente de leitura acima como conferência operacional. O launcher oficial inicia o harness em uma sessão PowerShell independente `-NoProfile`; o setup do harness repete automaticamente a prova Docker antes de criar o `DataSource`, e `assertCycle01DatabaseReady` valida marcador singleton, schema e histórico antes da criação de fixtures.

O marcador identifica a instância sintética e não é histórico de migration: ele é criado em uma tabela distinta antes das migrations; a tabela `public.migrations` é criada e preenchida somente pelo runner TypeORM. Uma falha em qualquer etapa bloqueia a reutilização do banco; não limpar, reparar nem repetir automaticamente. Use um container/banco/UUID novos após qualquer resultado incerto.

### Evidência do destino Docker e limites

O provisionador e o runner consultam `docker context show`, inspecionam o endpoint configurado de `desktop-linux` e executam `docker --context desktop-linux inspect --type container movy-cycle01-postgres`. A prova exige endpoint local Docker Desktop por named pipe, container único com nome e imagem esperados, estado `running` e exatamente a publicação `127.0.0.1:55433` para `5432/tcp` em `HostConfig` e `NetworkSettings`, sem outras portas publicadas. Overrides `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_TLS_VERIFY` e `DOCKER_CERT_PATH` bloqueiam o fluxo. A conexão PostgreSQL também valida usuário, database, schema, TLS e endereço interno local.

Essa inspeção comprova a configuração observada no Engine selecionado naquele momento; não é atestação criptográfica do host, do daemon, da imagem ou do conteúdo dos dados. Um administrador local ou código na mesma conta pode alterar o Engine entre a inspeção e a conexão. A inspeção também não substitui a confirmação operacional de que esse container foi criado para o Ciclo 01, nem protege contra comprometimento do Windows/daemon. O nome do projeto/volume não deve ser reutilizado, e o container não deve compartilhar volume com outros projetos. O harness HTTP agora repete a inspeção do contexto, endpoint, estado do container e publicação de porta imediatamente antes de criar o `DataSource`. Essa verificação reduz a janela de configuração divergente, mas não elimina a corrida entre inspeção e conexão nem atesta criptograficamente o daemon ou o conteúdo do banco.

Comandos futuros de diagnóstico read-only, executados somente após autorização operacional:

```powershell
docker context show
docker context inspect desktop-linux
docker --context desktop-linux inspect --type container movy-cycle01-postgres
```

### Runner de migrations

O comando dedicado é `migration:run:cycle01-synthetic`. Ele aceita somente `MOVY_CYCLE01_DATABASE_URL` e `MOVY_CYCLE01_CLONE_ID` no ambiente da execução; não importa o DataSource compartilhado e não carrega o arquivo `.env`. Rejeita configurações de banco, Redis, libpq, dotenv e TypeORM concorrentes.

Antes de qualquer migration, confirma usuário movy_test, database movy_test, schema public, TLS desativado, endpoint de servidor local, ausência da tabela de histórico e ausência de objetos de aplicação, funções, tipos, schemas ou large objects preexistentes. Objetos pertencentes somente às extensões PostGIS permitidas são tolerados para compatibilidade com a imagem PostGIS; o código exige a disponibilidade da versão 3.7 e, se já instalada, versão 3.7. Se PostGIS ainda não estiver habilitado no banco, a role precisa ser superuser para que a migration possa criá-lo; os privilégios de criação no banco e no schema public também são verificados antes da execução.

O runner exige o registro exato e ordenado das cinco migrations, executa `migrationsRun=false`, `synchronize=false` e `transaction=all`, e valida o histórico final. Aplica `lock_timeout` de 5 segundos e um advisory transaction lock antes do preflight; o preflight, a verificação da lista pendente, a execução e as pós-condições usam o mesmo QueryRunner e a mesma transação, com um único commit após validação. Em falha, tenta rollback e não limpa nem reaproveita a base. Ele nunca cria nem altera a tabela de identidade do clone; o provisionador independente é a única etapa autorizada a criá-la, antes do runner.
