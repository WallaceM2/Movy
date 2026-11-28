# Ambiente de desenvolvimento

Este documento descreve os requisitos e comandos reproduzíveis para desenvolver a MOVY. Valores de máquina, arquivos de ambiente preenchidos, nomes locais de containers e estado operacional não pertencem à documentação versionada.

## Versões do projeto

| Ferramenta | Versão/política |
| --- | --- |
| Node.js | 24.21.0, fixado em `.node-version`; faixa do workspace `>=24.15.0 <25`. |
| pnpm | 11.25.0, fixado em `packageManager` no `package.json`. |
| Turborepo | 2.11.13. |
| TypeScript | 5.9.3 na API e toolchain compartilhada. |
| PostgreSQL/PostGIS | Imagem local `postgis/postgis:18-3.7`. |
| Redis | Imagem local `redis:8.2`. |

As dependências exatas da API estão declaradas em `services/api/package.json` e travadas em `pnpm-lock.yaml`. Os workspaces mobile e web permanecem sem produto funcional nesta fase.

## Requisitos

- Git e Node.js na faixa indicada.
- Corepack ou pnpm 11.25.0 já disponível no ambiente de desenvolvimento.
- Docker Engine e Docker Compose para testes de integração reais.
- Acesso de rede ao registry npm apenas quando o cache local não contiver os pacotes necessários.
- Xcode em macOS para builds iOS locais. A configuração mobile será detalhada na fase correspondente.

Não é necessário instalar ferramentas globalmente nem alterar configurações permanentes do sistema para executar a API.

## Configuração

1. Se `.env` ainda não existir, copie `.env.example` e preencha valores sintéticos de desenvolvimento. Não substitua um arquivo já preenchido; mantenha `.env` fora do Git.
2. Se `infrastructure/.env.local` ainda não existir, copie `infrastructure/compose.env.template`, usando uma senha aleatória local e portas livres. Não substitua a configuração de infraestrutura existente.
3. Inicie somente PostgreSQL/PostGIS e Redis conforme [infraestrutura local](../infrastructure/README.md).
4. Instale as dependências travadas:

```powershell
pnpm install --frozen-lockfile
```

`NODE_ENV` é obrigatório e aceita apenas `development`, `test` ou `production`; não há fallback silencioso para desenvolvimento. O template `.env.example` define explicitamente `development`. A CLI de migrations aplica a mesma exigência e recusa configurações incompletas antes de conectar ao banco.

## Comandos de validação

Execute da raiz do monorepo:

```powershell
pnpm check:structure
pnpm --filter @movy/api lint
pnpm --filter @movy/api typecheck
pnpm --filter @movy/api build
pnpm --filter @movy/api test
pnpm --filter @movy/api test:integration
pnpm audit
```

Os testes de integração exigem serviços reais isolados e configuração explicitamente apontada ao banco `movy_test` e Redis local DB 0. O preflight recusa alvos fora dos limites de teste. A suíte não deve consumir ou alterar filas compartilhadas. Não limpe o banco de teste manualmente sem revisar a finalidade dos dados.

### Configuração segura dos testes de integração

O helper central `services/api/scripts/environment.cjs` carrega o `.env` da raiz do monorepo com `dotenv` e `override: false`: variáveis exportadas pelo processo têm precedência e nunca são substituídas silenciosamente. `data-source.ts`, o preflight e o setup do Jest usam esse helper. O Jest executa o setup antes de carregar cada suíte, inclusive aquelas que não importam o DataSource.

O preflight pode ser executado sem conectar a serviços:

```powershell
pnpm --filter @movy/api exec node ./scripts/require-integration-env.mjs
```

Ele exige PostgreSQL com protocolo `postgres:` ou `postgresql:`, autoridade literal `127.0.0.1:55432`, usuário `movy_test`, senha local não vazia e banco `movy_test`; rejeita query strings e fragmentos. Exige Redis `redis://127.0.0.1:56379/0`, sem usuário, senha, query ou fragmento. Mensagens não exibem valores de conexão. Se uma variável do processo divergir do `.env`, prevalece o processo e o preflight falha se o destino não cumprir os limites.

O script genérico `migration:run` continua usando `DATABASE_URL` para operações deliberadas de desenvolvimento. O comando específico `migration:run:passenger-test` aceita apenas o alvo local validado por `MOVY_TEST_DATABASE_URL`. Antes de qualquer DDL, ele compara a URL efetiva do DataSource, confirma no servidor `current_user`, `current_database()` e `current_schema()`, exige o registry completo com as duas migrations anteriores aplicadas, `public.user_profiles` presente e `updated_at` ausente. Se a migration Passenger não estiver registrada no código, o comando falha fechado. Divergências interrompem a execução sem reparo automático.

A migration específica também exige `MOVY_MIGRATION_LOCK_TIMEOUT` definido explicitamente no processo para um intervalo PostgreSQL finito e diferente de zero, revisado para a janela operacional aprovada. Não existe valor padrão escolhido pelo projeto. O runner usa um advisory lock sem espera e executa o DDL e o registro da migration na mesma transação; timeout ou falha fazem rollback. A migration cria somente `PassengerProfileUpdatedAt1795737600000`. Não execute o comando sem autorização para essa mudança de schema.

As suítes de integração não executam migrations. Antes de conectar, verificam que o DataSource usa PostgreSQL, URL exatamente igual à validada, sem sobrescritas de host/porta/usuário/banco ou `extra` que alterem o destino, schema público, tabela `migrations` padrão, TLS local desligado e `migrationsRun`/`synchronize` desativados. Depois, uma verificação somente leitura exige a identidade PostgreSQL `movy_test/movy_test/public`, tabela de histórico presente e histórico exatamente igual à sequência registrada. A sequência base contém as duas migrations já publicadas; quando `PassengerProfileUpdatedAt1795737600000` estiver registrada, ela também deve estar aplicada e `user_profiles.updated_at` deve existir. A coluna não pode existir antes de sua migration ser registrada. Migrations extras, ausentes ou pendentes, ou schema divergente bloqueiam as suítes. `migration:show:passenger-test` também é somente leitura; diferente de `DataSource.showMigrations()` do TypeORM, não cria tabela de histórico.

O teste `test:integration-env` exercita a validação local de URLs sem abrir sockets. Ele não substitui as suítes de integração: conexões reais e comportamento de PostgreSQL/Redis continuam pendentes até execução separada e autorizada com serviços isolados. Uma migration pendente nunca será aplicada pelas suítes.

## Políticas locais e de produção

- Desenvolvimento/teste podem usar Redis local sem senha; `.env.example` deixa a senha vazia.
- Produção exige `NODE_ENV=production`, TLS para PostgreSQL e Redis e senha Redis com pelo menos 32 caracteres. Autenticação gerenciada para Redis não está integrada.
- A query de `DATABASE_URL` não pode conter opções TLS reconhecidas pelo driver PostgreSQL. O validador compartilhado pela API e pela CLI rejeita `ssl`, `sslmode`, `sslcert`, `sslkey`, `sslrootcert`, `sslnegotiation` e `uselibpqcompat`, inclusive com caixa diferente ou nome percent-encoded; escapes percentuais malformados também são rejeitados. Uma montagem compartilhada entrega as opções TLS e o tamanho do pool à API e à CLI. Testes unitários verificam que o pool TypeORM recebe `rejectUnauthorized: true`; eles não realizam handshake nem validam uma cadeia de certificados real. Configure o TLS PostgreSQL pela aplicação (`DATABASE_SSL`); não inclua certificados ou opções TLS na URL. Um certificado CA próprio ainda não tem configuração dedicada; se um provedor futuro exigir CA adicional, será necessária uma configuração explícita e revisada. Parâmetros comuns, como `application_name`, continuam permitidos.
- CORS em produção aceita somente origens HTTPS explícitas. HTTP é limitado a loopback local em desenvolvimento/teste.
- Swagger fica indisponível em produção; tentar habilitá-lo pela variável de ambiente faz a validação falhar.
- Segredos de produção devem vir de um secret manager. Não use credenciais de desenvolvimento em ambientes implantados.

## Plataformas mobile

Expo/React Native ainda não possui telas ou fluxos simulados. Quando essa fase começar, a configuração deverá registrar versões de Android Studio, Android SDK e JDK compatíveis. Builds iOS locais dependem de macOS/Xcode; outros fluxos de build precisam ser avaliados separadamente.
