# Auditoria do Ciclo 11 — política TLS PostgreSQL

**Data:** 2026-11-27

**Escopo:** validação de `DATABASE_URL`, montagem de opções TypeORM/PostgreSQL, testes e documentação. Nenhuma integração com serviço externo foi realizada.

## Contexto recuperado

- No Ciclo 09, a política foi ajustada para rejeitar na URL os parâmetros que permitem ao `pg-connection-string` controlar TLS. A política já identificava parâmetros percent-encoded, repetidos e com variação de caixa.
- A revisão do Ciclo 10 não registrou handshake TLS real e identificou a falta de um teste que observasse as opções efetivamente entregues ao pool, além da ausência de um caso para escape percentual malformado.
- A auditoria do Ciclo 10 não identificou configuração de banco externo ou de produção. Os bancos locais `movy_dev` e `movy_test`, usados em ciclos anteriores, continuam conceitualmente distintos; este ciclo não os acessou.

## Alterações

- `database-environment.ts` rejeita escapes `%` sem dois dígitos hexadecimais na query e retorna erro controlado, sem ecoar a URL.
- O novo `createPostgresConnectionConfiguration` valida e produz URL, TLS e tamanho de pool para uso compartilhado.
- O DataSource da CLI de migrations e a factory do módulo Nest agora usam essa mesma montagem. Em produção, ambos produzem `ssl: { rejectUnauthorized: true }`.
- Os testes criam o DataSource TypeORM de produção, substituem somente o construtor `pg.Pool` por um stub local e observam as opções recebidas pelo pool. O stub encerra a tentativa antes de qualquer conexão ou rede.
- Testes cobrem a rejeição de configuração incompleta antes de construir/tentar conexão, e validam o caso inválido através dos validadores públicos usados pela API e pela CLI.

## Validações executadas

| Comando | Resultado |
| --- | --- |
| `pnpm --filter @movy/api test --runTestsByPath src/database/database-environment.spec.ts src/database/data-source.spec.ts src/config/environment.spec.ts` | Aprovado: 3 suítes, 18 testes. |
| `pnpm test` | Aprovado: 17 suítes, 58 testes unitários/HTTP. |
| `pnpm build` | Aprovado. |
| `pnpm typecheck` | Aprovado após corrigir o estreitamento do tipo PostgreSQL no teste. A primeira execução encontrou somente esse erro de tipagem. |
| `pnpm lint` | Aprovado, sem warnings. |
| `pnpm check:structure` | Aprovado: 10 workspaces e caminhos-base presentes. |
| `pnpm audit --prod` e `pnpm audit` | Ambos aprovados: nenhuma vulnerabilidade conhecida reportada. |
| Varredura local de arquivos rastreados por padrões de tokens de alta confiança e arquivos de ambiente preenchidos | Aprovada: nenhum achado. A varredura não imprimiu valores de arquivos. |

## Evidência e limites

1. **Escape percentual malformado:** rejeitado como `DATABASE_URL (query contains a malformed percent escape)` por `validateEnvironment` (API) e `validateDatabaseEnvironment` (CLI). A mensagem não inclui credenciais nem o conteúdo da URL.
2. **TLS entregue ao driver/pool:** `rejectUnauthorized: true` foi observado no objeto passado ao construtor `pg.Pool` pelo driver TypeORM, tanto com as opções da API como com as da CLI.
3. **Política comum:** ambas as factories usam `createPostgresConnectionConfiguration`; testes verificam a mesma URL, TLS e tamanho de pool.
4. **Falha antes de conectar:** produção sem `DATABASE_SSL=true` e URLs com opção TLS proibida falham na validação antes da inicialização/conexão.
5. **Handshake real:** não houve handshake TLS. A validação do construtor do pool não demonstra negociação de rede, aceitação do certificado pelo servidor, validade da cadeia CA ou comportamento de um ambiente de produção.

Os testes direcionados e a suíte completa executaram somente Jest, com configuração sintética e um pool interceptado. Não foram executados testes de integração, migrations, comandos contra bancos, Redis, filas ou containers. Nenhuma dependência foi instalada ou atualizada.

## Git e publicação

No início, `main` estava no commit `7fd24e31fd5e00beb920ff9ebdf45d4c39b3abc6`, com dez commits locais à frente e nenhum atrás da referência local `origin/main` (`0ab127ed7eefca176f38f3f51e58c106d114ba1f`). Os dois arquivos `docs/docker-diagnosis-cycle02.md` e `docs/docker-diagnosis-cycle03.md` estavam não rastreados e devem continuar fora dos commits. Os commits do Ciclo 11 foram acrescentados localmente sem reescrever os dez anteriores; não houve push.

A consulta remota anterior a `origin` falhou com `Empty reply from server`; portanto, não foi possível confirmar o estado vivo do repositório remoto. CI remoto, push e publicação não foram executados.
