# Fase 2 — Ciclo 04A: Cadastro e gestão de veículos

## Escopo entregue

O Ciclo 04A estabelece a gestão de veículos próprios para contas Driver. Foram adicionados os endpoints versionados para listar, cadastrar, consultar, atualizar e remover logicamente veículos. O proprietário é sempre obtido da sessão autenticada. O ciclo não implementa documentos, upload, análise administrativa, elegibilidade, viagens ou aprovação operacional.

Todo veículo criado recebe estado `draft`. O banco restringe esse campo a `draft` nesta etapa, portanto nenhum veículo pode ser tratado como aprovado ou operacional.

## Contrato HTTP

| Método | Rota | Permissão |
| --- | --- | --- |
| GET | `/api/v1/drivers/me/vehicles` | `driver:vehicles:read:self` |
| POST | `/api/v1/drivers/me/vehicles` | `driver:vehicles:create:self` |
| GET | `/api/v1/drivers/me/vehicles/:vehicleId` | `driver:vehicles:read:self` |
| PATCH | `/api/v1/drivers/me/vehicles/:vehicleId` | `driver:vehicles:update:self` |
| DELETE | `/api/v1/drivers/me/vehicles/:vehicleId` | `driver:vehicles:remove:self` |

O cadastro exige `Idempotency-Key` no formato UUID v4. Repetir a mesma chave e os mesmos dados retorna o recurso já criado; reutilizar a chave com dados diferentes resulta em conflito. A listagem aceita paginação limitada e `includeRemoved`; por padrão inclui o histórico removido.

Os campos comuns são categoria (`car` ou `motorcycle`), marca, modelo, versão, ano de fabricação, ano-modelo, cor e placa. Carros aceitam quantidade de portas, assentos e ar-condicionado; motos aceitam cilindrada. Campos específicos da categoria oposta são rejeitados. Textos são normalizados; placa é convertida para maiúsculas. Nenhum critério de idade ou elegibilidade foi acrescentado.

## Integridade e persistência

A migration `DriverVehicles1795824000000` cria `driver_vehicles`, chaves estrangeiras para perfil e usuário, restrições de categoria/slot/campos, índice de consulta e índice único parcial para slots ativos. Cada perfil Driver tem slots `1..3` independentes por categoria; veículos com `removed_at` definido deixam de ocupar slot sem apagar o histórico.

Criação, atualização e remoção são transacionais com o registro de auditoria. Criação bloqueia a linha do perfil Driver com `FOR UPDATE` antes de verificar a chave idempotente e reservar o menor slot livre. O índice único parcial permanece como proteção concorrente no banco. Remoção é lógica e irreversível; um trigger impede `DELETE` físico e alterações de proprietário, categoria, slot, chave de idempotência ou estado do fluxo.

As migrations do projeto são executadas em ordem e transacionalmente. A migration de veículos é registrada após as migrations base e, quando presente, a migration Passenger já existente. O runner dedicado de Passenger permanece restrito à migration Passenger e deixa a migration de veículos pendente. A migration de veículos é forward-only conforme a política de preservação de histórico; uma correção futura deve usar migration compensatória revisada.

## Autorização e auditoria

As rotas exigem sessão ativa, role Driver exclusiva e permissões específicas. Rotas com identificador exigem política explícita de recurso e resolver registrado; recursos ausentes ou pertencentes a outra conta respondem como inexistentes. A camada de serviço repete o escopo de propriedade em suas consultas. Os DTOs usam allowlist estrita, transformação/validação e rejeitam propriedades extras.

Eventos `driver.vehicle.created.v1`, `driver.vehicle.updated.v1` e `driver.vehicle.removed.v1` são escritos na mesma transação da alteração. A auditoria registra ator, recurso, request ID e categorias/campos alterados, sem registrar placas ou valores pessoais dos campos.

## Testes e evidências

- Testes de serviço cobrem limites independentes 3+3 sob chamadas concorrentes usando serialização simulada do lock, idempotência, liberação e reutilização de slot, remoção repetida, validação de sessão e rollback de auditoria.
- Testes HTTP cobrem autenticação/role/permissão, derivação do proprietário da sessão, ownership, falha fechada, DTO estrito e campos específicos de categoria.
- Testes PostgreSQL de integração verificam FKs, índice parcial, constraints, triggers, limites, idempotência, remoção, auditoria e rollback de dados sintéticos dentro de transação.
- A suíte PostgreSQL/Redis real depende do preflight e de ambiente de teste isolado. O resultado da execução local e do CI remoto deve ser registrado no relatório de entrega; código e testes sem execução real não contam como validação de integração.

## Limites desta etapa

Os estados de submissão e revisão, documentos, correção/reenvio, aprovação administrativa, catálogo de marcas/modelos e regras de elegibilidade por cidade ficam fora do Ciclo 04A. Os Ciclos 04B e 04C não fazem parte desta alteração. Nenhum veículo cadastrado nesta etapa está habilitado para trabalho.
