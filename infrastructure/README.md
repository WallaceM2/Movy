# Infraestrutura local MOVY

O Compose inicia apenas PostgreSQL 18 com PostGIS 3.7 e Redis 8.2. API, painel, site, provedor financeiro e dados de demonstração não fazem parte destes serviços.

## Preparar o ambiente

Execute os comandos a partir da raiz do repositório. Se o arquivo local ainda não existir, crie-o a partir do modelo ignorado pelo Git e defina uma senha aleatória de desenvolvimento. Não substitua um arquivo local já preenchido:

```powershell
if (-not (Test-Path infrastructure/.env.local)) { Copy-Item infrastructure/compose.env.template infrastructure/.env.local }
```

Edite `infrastructure/.env.local` localmente. Ajuste `POSTGRES_PORT` e `REDIS_PORT` se as portas padrão estiverem ocupadas. Não copie o arquivo preenchido para issues, chats ou documentação.

Se `.env` da API ainda não existir, copie `.env.example` e ajuste as URLs para os serviços locais e para o banco de desenvolvimento. Não substitua um arquivo já preenchido. Gere segredos de teste próprios; não use credenciais reais.

## Iniciar e verificar

```powershell
docker compose --env-file infrastructure/.env.local -f infrastructure/compose.yaml config --quiet
docker compose --env-file infrastructure/.env.local -f infrastructure/compose.yaml up -d postgres redis
docker compose --env-file infrastructure/.env.local -f infrastructure/compose.yaml ps
```

As portas são publicadas somente no loopback. Os volumes são persistentes para que os dados locais continuem disponíveis após reinício dos containers. O comando `up` pode iniciar ou reutilizar os serviços declarados; confira `ps` e o nome do projeto Compose antes de operar em uma instalação já existente.

Não use `down -v`, remoção de volumes ou comandos de prune como rotina de desenvolvimento. Se precisar apenas interromper os serviços, use `docker compose --env-file infrastructure/.env.local -f infrastructure/compose.yaml stop`; isso preserva os volumes.

## Banco e migrations

Use `movy_dev` para iniciar a API local e `movy_test` para integração. Configure `DATABASE_URL`, `MOVY_TEST_DATABASE_URL` e `MOVY_TEST_REDIS_URL` em `.env` local, seguindo `.env.example`. Testes usam dados sintéticos e seu preflight recusa destinos fora dos limites locais de teste.

```powershell
pnpm --filter @movy/api migration:show
pnpm --filter @movy/api migration:run
pnpm --filter @movy/api test:integration
```

As migrations são versionadas, transacionais e a fonte de verdade do schema. Revise o alvo e a variável `NODE_ENV` antes de executar comandos de migration; produção exige `NODE_ENV=production` e TLS do PostgreSQL. A CLI falha antes de conectar se a configuração estiver ausente ou inválida.

## Redis e filas

Redis é infraestrutura de cache/fila, não fonte de verdade para dados de negócio. Desenvolvimento e teste podem usar Redis local sem senha. Produção exige TLS e senha; autenticação gerenciada não está integrada.

Testes de workers e outbox devem usar filas isoladas. A suíte de integração não deve reprocessar, remover nem alterar filas compartilhadas. Para investigar uma fila fora da suíte, use consultas de leitura e registre os limites da investigação sem incluir IDs ou payloads em documentação pública.

## Operação antes de produção

Definir rede privada, TLS/autenticação do PostgreSQL e Redis, secret manager, métricas, alertas, backups/PITR e restauração testada. Revisar o pin por digest das imagens e a política de atualização antes de publicação. Nenhum serviço ou provedor externo está configurado nesta fase.
