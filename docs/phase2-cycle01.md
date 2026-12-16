# MOVY — Fase 2, Ciclo 01
## Autorização fail-closed e autorização por recurso

**Data:** 2026-11-27

**Estado:** implementado e validado localmente; critérios deste ciclo atendidos; aguarda revisão do proprietário.

**Escopo:** endurecimento da autorização HTTP existente e base genérica para autorização contextual. Sem endpoints de domínio, viagens, pagamentos, migrations ou alterações financeiras.

## 1. Diagnóstico inicial

O guard de permissões permitia acesso quando uma rota não declarava permissões. `/auth/me` e `/auth/logout` estavam protegidas por guards locais; login/refresh e health não tinham uma convenção de política pública central. Não havia abstração reutilizável para vínculo ou escopo de recurso. Os controllers existentes expõem somente autenticação e health, sem endpoints de mobilidade.

Estado Git observado antes da edição: branch `main`, HEAD `b90ba970845d52e94288c465cbfebd61f2e338be`, 13 commits locais à frente da referência local `origin/main` (`0ab127ed7eefca176f38f3f51e58c106d114ba1f`), sem alterações rastreadas/staged. Seis documentos não rastreados preexistentes foram preservados integralmente: `audit-cycle15.md`, `audit-cycle17.md`, `docker-diagnosis-cycle02.md`, `docker-diagnosis-cycle03.md`, `planning-cycle14.md` e `planning-cycle16.md`.

## 2. Arquivos e pontos de entrada inspecionados

- `services/api/src/app.module.ts`, `auth.module.ts`, `auth.controller.ts`, `auth.types.ts`, `jwt-auth.guard.ts`, `permissions.guard.ts`, decorators de permissões, controllers de health e módulos relevantes.
- Testes `auth-authorization.http.spec.ts`, `app.integration.spec.ts` e testes existentes da API.
- `docs/audit-cycle17.md`, `docs/architecture.md`, `docs/security.md`, `docs/DECISIONS.md`, `docs/PROJECT_STATUS.md`, `docs/ROADMAP.md` e `README.md`.
- Referência oficial NestJS sobre lifecycle/ordem de guards e registro de guards globais por `APP_GUARD`.

## 3. Comportamento anterior e novo

**Antes:** ausência de metadados de permissão não negava acesso; autenticação dos endpoints dependia de `UseGuards` local; autorização por recurso não tinha contrato compartilhado.

**Agora:** quatro guards globais, registrados por DI, processam cada handler HTTP nesta ordem:

1. Validar que existe exatamente uma política válida e local ao método.
2. Validar JWT, sessão e usuário ativo, exceto quando a política explícita é pública.
3. Exigir permissões RBAC para políticas de permissão e recurso.
4. Resolver o recurso no servidor e validar relacionamento/contexto quando a política requer recurso.

Metadata ausente, múltipla/conflitante, malformada, herdada ou definida no controller falha fechada. Contextos que não são HTTP também são negados até que tenham política compatível própria. Erros não incluem identificadores ou dados do recurso.

## 4. Arquitetura de autorização adotada

Decorators centralizados em `route-access-policy.decorator.ts`:

- `@PublicRoute()` — libera apenas o handler identificado; autenticação é omitida explicitamente.
- `@AuthenticatedRoute()` — exige identidade e sessão ativa sem permissão funcional adicional.
- `@RequirePermissions(...codes)` — exige todas as permissões declaradas, atribuídas por papéis ativos.
- `@RequireResourceAccess({...})` — exige uma permissão e checagem de contexto do recurso.

`RouteAccessPolicyGuard` valida metadata method-only sem herança. `JwtAuthGuard` autentica; `PermissionsGuard` carrega permissões e contexto de autorização; `ResourceAccessGuard` delega a um resolver server-side registrado por tipo e a `ResourceAuthorizationService`.

## 5. Rotas públicas e protegidas

Foram marcados explicitamente como públicos `/auth/login`, `/auth/refresh`, `/health/live` e `/health/ready`. `/auth/me` e `/auth/logout` declaram `@AuthenticatedRoute()` e continuam exigindo sessão ativa. A suíte verifica diretamente as políticas dos handlers reais e exerce o comportamento HTTP dos guards.

## 6. Autorização por recurso

O snapshot retornado pelo resolver contém tipo/ID canônicos, proprietários, usuários legitimamente vinculados, escopos do recurso e escopos do ator. O resolver recebe identidade extraída da sessão validada. O serviço exige a permissão explícita e aplica uma das relações permitidas na política: proprietário, vínculo ou escopo. IDs vindos do cliente não comprovam relacionamento. Recurso inexistente, IDOR ou snapshot incoerente responde 404; ausência de configuração do resolver nega acesso. Papel administrativo, sozinho, não concede acesso.

Esta é uma fundação genérica; não foram inventadas regras de viagem, cidade, motorista ou operação. Ainda não existem endpoints ou implementações concretas de resolvers para recursos de mobilidade. Os serviços de domínio futuros devem repetir a checagem com a mesma leitura/transação da operação para fechar janela TOCTOU entre o guard e a execução do handler.

## 7. Arquivos modificados e criados

**Modificados:**

- `services/api/src/auth/auth.controller.ts`, `auth.module.ts`, `auth.types.ts`, `jwt-auth.guard.ts`, `permissions.decorator.ts`, `permissions.guard.ts`.
- `services/api/src/health/health.controller.ts`.
- `services/api/test/app.integration.spec.ts`, `auth-authorization.http.spec.ts`.
- `README.md`, `docs/DECISIONS.md`, `docs/PROJECT_STATUS.md`, `docs/ROADMAP.md`, `docs/architecture.md`, `docs/security.md`.

**Criados:**

- `services/api/src/auth/authorization-guard.providers.ts`.
- `services/api/src/auth/route-access-policy.decorator.ts`, `route-access-policy.guard.ts`, `route-access-policy.guard.spec.ts`.
- `services/api/src/auth/resource-authorization.types.ts`, `resource-authorization.service.ts`, `resource-authorization.service.spec.ts`.
- `services/api/src/auth/resource-access.guard.ts`, `resource-access-resolver.registry.ts`, `resource-access-resolver.registry.spec.ts`.
- `docs/phase2-cycle01.md`.

Não houve alteração em dependências, lockfile, schema, migrations, Docker, ledger ou regras financeiras.

## 8. Testes adicionados

- Testes unitários da política de rota: ausência, handler próprio, herança, metadata de classe, contexto não HTTP e políticas atuais das rotas reais de auth/health.
- Testes do serviço de autorização: identidade ausente, permissão obrigatória, ownership, vínculo, admin sem escopo, admin com permissão/escopo e snapshot inválido.
- Testes do registry: resolução por tipo e falha para registro inválido/duplicado.
- Teste HTTP Nest/Supertest com os guards reais: rota sem política, pública explícita, identidade ausente/inválida/válida, política conflitante, permissão ausente/incorreta/correta, propriedade/vínculo, ID de outro usuário, admin sem escopo e resolver ausente.
- O spec de integração preexistente foi ajustado para adotar a mesma lista de guards globais.

## 9. Comandos executados e resultados reais

| Comando | Resultado |
| --- | --- |
| `pnpm --filter @movy/api typecheck` | Aprovado |
| `pnpm --filter @movy/api build` | Aprovado |
| `pnpm --filter @movy/api lint` | Aprovado, zero warnings |
| `pnpm --filter @movy/api test` | Aprovado: 20 suítes, 77 testes, 0 falhas |
| `pnpm check:structure` | Aprovado: 10 workspaces e caminhos-base presentes |
| `git diff --check` | Aprovado; Git avisou que quatro documentos com CRLF serão normalizados para LF no próximo acesso do Git |

Jest emitiu o aviso conhecido de `ExperimentalWarning` para VM Modules. Isso não causou falha.

## 10. Build, regressões e revisão de segurança

Build, typecheck e lint passaram na árvore atual. Os testes exercitam lógica real dos guards, política do metadata e resposta HTTP; `JwtService` e a consulta RBAC são fronteiras substituídas no harness HTTP, portanto essa suíte não prova conectividade ou comportamento PostgreSQL real. O teste unitário também confirma que as rotas atuais de login/refresh permanecem públicas e `/auth/me`/logout autenticadas. Os testes da API existentes rodaram na suíte padrão e passaram.

A revisão de código não encontrou bypass por ausência/herança/conflito de metadata nem bypass administrativo sem permissão/escopo. A autorização contextual é fornecida por snapshots confiáveis do resolver; o framework não torna seguro um resolver futuro que use dados do cliente. Revisão automatizada não equivale a pentest, threat modeling independente ou validação operacional.

## 11. Limitações conhecidas

- O teste `app.integration.spec.ts` executa `migrationDataSource.runMigrations()` (linha 114). O harness de integração, testes com PostgreSQL/Redis e migrations **não foram executados** neste ciclo: não houve mudança de schema, e a instrução exige necessidade demonstrada e autorização específica para rodar migrations.
- Não houve handshake TLS, conexão externa, operações em bancos/filas, auditoria de dependências, CI remoto, deploy ou teste de carga.
- A camada de recurso não possui resolver de domínio concreto porque nenhum endpoint de domínio foi criado. O teste cobre o framework genérico com snapshot controlado.
- Serviços de domínio futuros precisam aplicar autorização também no limite transacional para prevenir TOCTOU.
- Nenhuma dependência foi instalada; versões existentes não foram alteradas.

## 12. Git e operações remotas

Após as alterações: branch `main`, HEAD ainda `b90ba970845d52e94288c465cbfebd61f2e338be`, 13 commits à frente da referência local `origin/main`. As alterações deste ciclo permanecem somente na árvore de trabalho; seis documentos não rastreados anteriores continuam preservados. Nenhum commit, push, fetch, deploy ou alteração remota foi realizado.

## 13. Critérios de aceite

| Critério | Estado | Evidência/limite |
| --- | --- | --- |
| Ausência de política nega | ATENDIDO | HTTP 403 e teste unitário |
| Rotas públicas explícitas | ATENDIDO | decorators e teste dos controllers reais |
| Rotas protegidas exigem sessão/permissão | ATENDIDO | testes HTTP/unitários, 77 testes da API aprovados |
| Base reutilizável de autorização por recurso | ATENDIDO COM RESSALVA | serviço/registry/guard testados; ainda não há resolver de produto |
| Isolamento por relação e ID | ATENDIDO NO FRAMEWORK | teste HTTP para propriedade, vínculo, IDOR e admin sem escopo |
| Sem regressão nos fluxos de auth | ATENDIDO NOS TESTES LOCAIS | suíte padrão passou; integração DB real não foi repetida |
| Build, lint e typecheck | ATENDIDO | três comandos aprovados |
| Documentação atualizada | ATENDIDO | arquitetura, segurança, decisões, status, roadmap, README e este relatório |
| Sem mudança financeira ou de negócio | ATENDIDO | nenhuma implementação ou migration financeira alterada |
| Integração PostgreSQL real | NÃO EXECUTADA | harness executa migrations; não necessária para a mudança de guards e fora da autorização atual |

## 14. Próximo ciclo

Revisar este diff e aprovar formalmente o Ciclo 01. O próximo ciclo só deve iniciar com autorização separada e escopo próprio; ao criar cada domínio, implementar seu resolver server-side e validação transacional correspondente. Não realizar commit ou push sem autorização.
## Execução operacional do harness isolado

O launcher oficial deve ser executado em uma sessão independente do Windows PowerShell, fora do terminal integrado do Codex. Abra uma nova sessão com:

    powershell.exe -NoProfile

Nessa sessão, defina `MOVY_CYCLE01_DATABASE_URL` e `MOVY_CYCLE01_CLONE_ID` apenas no ambiente do processo, usando os valores fornecidos pelo provisionamento autorizado do clone. Não grave esses valores em arquivos, não os coloque em argumentos de processo ou no histórico do shell e não os imprima.

Na sessão independente, use a raiz da worktree e inicie diretamente o launcher exato por uma nova instância do Windows PowerShell com `-NoProfile` e `-File`:

    Set-Location '<raiz da worktree Movy>'
    $launcherPath = (Resolve-Path '.\services\api\scripts\run-cycle01-authorization.ps1').Path
    & "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File $launcherPath
    $launcherExitCode = $LASTEXITCODE

O processo pai do Node deve ser o PowerShell iniciado com `-NoProfile -File` apontando exatamente para `services/api/scripts/run-cycle01-authorization.ps1`. O runner verifica essa origem e exige o handshake de uso único pelo named pipe antes de iniciar Jest. Chamada direta do CJS, invocação interativa do script, execução por pnpm/npm e caminhos alternativos são recusados. Não execute no terminal integrado do Codex e não chame o CJS diretamente. Não há script pnpm/npm alternativo nem carregamento de `.env`.

Antes de iniciar Node, o launcher remove temporariamente `NODE_OPTIONS`, `NODE_PATH` e configurações dotenv conhecidas, restaurando-as ao encerrar. O pipe local usa nome e desafio aleatórios por execução; o runner deve responder com o UUID do clone e seu PID, que o launcher verifica contra o cliente conectado. A prova é um canal local de uso único, não uma assinatura criptográfica nem uma proteção contra código malicioso executado sob a mesma conta Windows. A verificação de ancestrais JavaScript é complementar e pode não enxergar processos já encerrados; ela não comprova sozinha toda a origem da sessão.

### Lease persistente do clone

O lease fica em `%LOCALAPPDATA%\MOVY-Cycle01-AuthorizationLeases`, obtido por `Environment.GetFolderPath(LocalApplicationData)`, e não depende de `TEMP` ou `TMP`. A rotina valida proprietário, ACL protegida limitada à conta atual e a `SYSTEM`, entradas e ACLs dos arquivos; recusa reparse points, estado inválido e diretório que resolva para dentro de `TEMP`/`TMP`. Falha de criação ou validação aborta antes do Jest.

O nome do arquivo contém SHA-256 do UUID em minúsculas; o UUID não aparece no nome nem no conteúdo do lease. A criação `wx` reserva o lease atomicamente, e cada avanço de estado é sincronizado. Execução concorrente é recusada. Interrupção deixa `.active`; falha ou timeout deixa `.blocked`; sucesso com teardown confirmado deixa `.completed`. Todos esses estados impedem nova execução do mesmo clone. Não há remoção automática por idade nem ao sair do processo. Perda do perfil local, falha de disco ou remoção manual ainda pode apagar o lease; nunca reutilize um clone se não for possível confirmar o estado do lease.

Para inspeção somente leitura do diretório e das ACLs:

    $leaseDirectory = Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)) 'MOVY-Cycle01-AuthorizationLeases'
    Get-ChildItem -Force -LiteralPath $leaseDirectory
    Get-Acl -LiteralPath $leaseDirectory

Os sufixos `.active`, `.blocked` e `.completed` significam, respectivamente, execução sem desfecho confirmado, execução falha/incerta e execução concluída com teardown confirmado. O nome é um hash e não contém o UUID. Não remova automaticamente nem manualmente um lease ativo, bloqueado ou concluído para tentar reutilizar o clone. Em caso de incerteza, preserve o lease e descarte o clone por procedimento separado, usando depois um clone novo com UUID diferente. Qualquer remoção manual exige comprovar previamente que o clone correspondente foi destruído.

**Validação operacional pendente:** ainda não foi verificado em sessão Windows PowerShell independente se o diretório real em `%LOCALAPPDATA%` tem as ACLs esperadas e se o lease concluído bloqueia uma segunda execução. Os testes unitários não substituem essa verificação. O provisionamento e a execução HTTP do harness também não foram autorizados nesta etapa.

### Limitação do lifecycle TypeORM

A versão travada é TypeORM 1.1.3. O harness usa o método público `driver.disconnect()` para tentar limpar uma conexão parcial, com deadline. O wrapper preserva como causa a exceção que `DataSource.initialize()` efetivamente devolve e falha fechado se a limpeza não for confirmada.

Dentro de `DataSource.initialize()`, o TypeORM já tenta cleanup: antes de `isInitialized`, chama `driver.disconnect()` e ignora falha; depois de `isInitialized`, chama `destroy()`. Se esse `destroy()` falhar, a implementação pode devolver o erro de cleanup em lugar da exceção inicial. Não há API pública que exponha a exceção inicial antes desse tratamento interno; o harness não altera métodos internos nem recupera uma causa que o TypeORM já substituiu. Nesse caso, o clone continua bloqueado pelo resultado não zero e o diagnóstico primário pode ser a falha de cleanup.

Os deadlines de cleanup de 2 segundos limitam quanto o chamador aguarda; `Promise.race` não cancela a operação subjacente. O processo Jest tem deadline de 30 segundos. Em timeout, o runner encerra o processo filho, mantém o clone bloqueado e não permite reutilização.

### Bootstrap sintético e identidade do clone

O fluxo futuro do banco sintético segue esta ordem, sem copiar ou consultar `movy_dev` ou o `movy_test` compartilhado:

1. Usar, em etapa operacional autorizada, exclusivamente `infrastructure/compose.cycle01.yaml`, com o projeto `movy-cycle01`, container `movy-cycle01-postgres`, volume `movy-cycle01-postgres-data`, rede `movy-cycle01-network` e publicação loopback `127.0.0.1:55433:5432`. Executar antes o preflight dedicado; não usar o Compose geral nem reutilizar recursos existentes.
2. Definir `MOVY_CYCLE01_DATABASE_URL` e um UUID v4 novo em `MOVY_CYCLE01_CLONE_ID` somente no processo PowerShell. O ambiente aceita apenas essas duas variáveis para banco/clone e rejeita configurações concorrentes, mesmo vazias. Nenhum valor deve ser gravado em `.env` ou exibido.
3. Executar `corepack pnpm --filter @movy/api cycle01:provision:marker`. O provisionador é separado do `MigrationExecutor`: verifica o Engine/contexto e o container dedicado antes de criar o DataSource; dentro de transação, exige banco novo sem histórico e sem objetos de aplicação. Só então cria `public.movy_cycle01_clone_identity`, insere uma única linha UUID e valida colunas, constraints, ownership, ausência de triggers/regras/RLS e correspondência do valor.
4. Executar `corepack pnpm --filter @movy/api migration:run:cycle01-synthetic`. O runner repete a prova Docker, aceita exclusivamente o marcador singleton exato como objeto preexistente, exige ausência de histórico e aplica apenas as cinco migrations registradas. O marcador não é inserido na tabela `public.migrations` e não é criado pelo runner.
5. Antes de iniciar o harness, conferir novamente o container com os comandos abaixo. No setup, `assertCycle01DatabaseReady` valida o marcador e o histórico antes de criar qualquer fixture; então use o launcher PowerShell independente já documentado.

Comandos futuros, somente após autorização operacional (o procedimento completo, incluindo a senha apenas no ambiente do processo, está em `docs/cycle01-migration-recovery.md`):

    corepack pnpm --filter @movy/api cycle01:preflight:docker
    docker compose --env-file infrastructure/compose.cycle01.env.example --project-name movy-cycle01 --file infrastructure/compose.cycle01.yaml config --quiet
    docker compose --env-file infrastructure/compose.cycle01.env.example --project-name movy-cycle01 --file infrastructure/compose.cycle01.yaml up --detach --wait --wait-timeout 120 --pull never postgres
    corepack pnpm --filter @movy/api cycle01:verify:docker
    corepack pnpm --filter @movy/api cycle01:provision:marker
    corepack pnpm --filter @movy/api migration:run:cycle01-synthetic

A inspeção automatizada do preflight, provisionador e runner exige o contexto local `desktop-linux`, o pipe local do Docker Desktop, imagem já disponível sem pull e ausência de conflitos de container, volume, rede e porta. A validação pós-inicialização exige container único saudável com `pg_isready`, labels do projeto, política de restart `no`, um único volume e rede exclusivos, e exatamente a porta `5432/tcp` publicada em `127.0.0.1:55433` tanto na configuração quanto no estado observado do Engine. O checker PostgreSQL confirma também a identidade lógica, TLS desativado e endereço interno privado/local. Isso reduz o risco de uma URL apontar para outro serviço, mas não é atestação criptográfica do host/daemon nem protege contra alteração administrativa ou substituição do container entre inspeção e conexão. O preflight e a criação Compose não são atômicos; não executar duas inicializações concorrentes e parar diante de qualquer recurso inesperado.

**Ressalva de integração:** o harness HTTP executa `assertCycle01DockerTarget` antes de construir ou inicializar o `DataSource`, e então valida a identidade e o estado PostgreSQL antes de criar fixtures. O operador ainda deve confirmar que o container e seu volume foram provisionados exclusivamente para o Ciclo 01; a inspeção em runtime verifica configuração observável, não a procedência dos dados nem alterações do daemon após a inspeção.
