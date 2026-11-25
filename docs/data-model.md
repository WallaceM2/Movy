# Modelo inicial de dados

Este é um desenho lógico para revisão. Não é uma migração aplicada nem uma promessa de schema completo. As primeiras migrações serão criadas na Fase 1 após fechar requisitos e retenção.

## Entidades e relações

- users 1:1 driver_profiles; users N:N roles por user_roles; users 1:N auth_sessions.
- users 1:N vehicles; driver_profiles N:N vehicles por driver_vehicles.
- service_areas 1:N trips; users 1:N trips como passageiro; driver_profiles 1:N trips como motorista.
- trips 1:N trip_events e 1:N trip_locations.
- users 1:N ledger_accounts; ledger_transactions 1:N ledger_entries; ledger_accounts 1:N ledger_entries.
- Agregados de domínio, como trips e ledger_transactions, 1:N outbox_events quando a operação gera eventos.

## Tabelas lógicas

| Entidade | Conteúdo principal | Relações e regras |
| --- | --- | --- |
| users | Identidade interna, contatos normalizados, estado e datas | UUID; e-mail/telefone únicos quando presentes; desativação/anonimização conforme regra de retenção. |
| auth_sessions | Hash do refresh token, família, dispositivo, validade e revogação | FK para users; tokens brutos não são persistidos; rotação detecta reutilização. |
| roles, permissions, user_roles | Papéis administrativos e operacionais e permissões | N:N; concessão administrativa auditada; autorização por recurso permanece obrigatória. |
| driver_profiles | Estado de cadastro/verificação e dados operacionais mínimos | Um perfil por user; documentos sensíveis devem ficar fora de logs e ter política própria. |
| vehicles, driver_vehicles | Veículos e vínculo com motorista | Placa normalizada única conforme escopo legal/operacional; vínculos com período e estado. |
| service_areas | Área de serviço, município e estado operacional | geometry(MultiPolygon, 4326), validação de geometria e índice GiST. |
| trips | Passageiro, motorista, área, estado, origem/destino e snapshot de cotação | Origem/destino geography(Point, 4326); moeda e preço cotado preservados como snapshot. |
| trip_events | Histórico ordenado de estados, autor e instante | Append-only; trip_id + sequência únicos; sem editar evento para corrigir histórico. |
| driver_presence | Última posição, disponibilidade, precisão e instante de atualização | Uma linha por motorista; atualização de baixa latência; expiração/retensão explícita. |
| trip_locations | Pontos de uma viagem, ator, sequência, precisão e instante | Acesso limitado à viagem; retenção e eventual particionamento por tempo definidos por volume e privacidade. |
| ledger_accounts | Contas de sistema e de titulares por moeda | Tipo contábil; conta de sistema pode não ter user; conta ativa controla moeda. |
| ledger_transactions | Operação de negócio, moeda, idempotência e instante de publicação | Uma moeda por transação; uma reversão por original; status publicado não volta para rascunho. |
| ledger_entries | Linhas de débito/crédito com valor positivo em unidade mínima | FK para transação e conta; pelo menos duas linhas; soma de débitos = soma de créditos por moeda. |
| ledger_account_balances | Projeção operacional de saldo, versão e atualização | Derivada e reconciliável; nunca é a fonte contábil. |
| audit_events | Ator, ação, recurso, resultado, request/trace id e instante | Append-only, minimizada e acessível somente a papéis autorizados. |
| outbox_events | Evento de domínio pendente para workers/fan-out | Gravado dentro da transação que alterou o domínio; tentativas e publicação rastreáveis. |

## Índices

- GiST em service_areas.boundary, driver_presence.location e trip_locations.location. Para queries por janela temporal, combinar índice espacial com B-tree de timestamp ou particionar após medir o volume.
- B-tree em trips(status, created_at), trips(rider_id, created_at DESC), trips(driver_id, created_at DESC) e service_areas(status).
- Índices únicos parciais para contatos quando não nulos, identidade/placa normalizada conforme escopo definido e apenas uma viagem ativa por passageiro/motorista.
- UNIQUE em trip_events(trip_id, sequence), trip_locations(trip_id, actor_id, sequence), ledger_transactions(operation_key) e ledger_entries(transaction_id, line_number).
- Índice parcial na outbox para eventos não publicados, ordenado por occurred_at.
- GIN só em JSONB com consultas e campos previamente identificados; não indexar payload arbitrário por padrão.
- BRIN por timestamp pode ajudar tabelas append-only volumosas e naturalmente ordenadas, depois de validar com plano de execução.

## Restrições de integridade

### Viagens e geografia

- FK com política de exclusão restritiva para eventos, viagens e registros financeiros; contas são desativadas ou desidentificadas conforme obrigações de retenção, não removidas em cascata.
- CHECK de latitudes/longitudes, precisão positiva, timestamps coerentes e estados conhecidos.
- Estados da viagem avançam por transições válidas na aplicação/serviço de domínio e são registrados no mesmo commit que trip_events e outbox.
- O índice parcial de viagem ativa impede solicitações concorrentes incompatíveis para o mesmo passageiro ou motorista.
- Coordenadas sempre usam SRID 4326 e ordem longitude/latitude na conversão de entrada. A API rejeita pontos fora da área habilitada.

### Ledger de partidas dobradas

- Valores são BIGINT positivos na menor unidade da moeda, como centavos de BRL; nunca FLOAT/DOUBLE e nunca soma em ponto flutuante.
- Cada ledger_transaction tem uma currency ISO-4217 e cada ledger_entry referencia uma ledger_account da mesma moeda. Conversão cambial, se existir no futuro, é explícita e compensada por contas de clearing em transações balanceadas.
- A rotina de publicação exige estado draft, chave idempotente, ao menos dois lançamentos, contas válidas e soma de débitos igual à soma de créditos. A publicação e atualização da projeção de saldo acontecem numa transação PostgreSQL com linhas de conta bloqueadas em ordem determinística.
- Usar constraint trigger diferível ou uma única rotina de postagem com privilégios restritos para rejeitar transação não balanceada ao commit. A implementação deve escolher e testar uma estratégia que cubra também escritas concorrentes.
- A aplicação de runtime não recebe permissão para alterar/excluir lançamentos publicados. Triggers e privilégios impedem UPDATE/DELETE; correção é nova transação inversa com reversal_of_id único.
- operation_key única torna o comando repetido idempotente. O resultado persistido é retornado ao retry em vez de lançar novamente.
- A projeção de saldos é atualizada atomicamente com a postagem, mas pode ser reconstruída e conciliada a partir dos ledger_entries. Qualquer divergência suspende operações dependentes e gera alerta/auditoria.
- Nenhuma credencial de pagamento ou dado de cartão entra nessas tabelas.

## Plano espacial e retenção

Use geography para distâncias e proximidade geodésica de coordenadas GPS; use geometry para polígonos operacionais e operações planares adequadas. Use ST_DWithin/ST_Intersects com índices GiST e validar os planos com EXPLAIN ANALYZE em dados representativos antes de definir limites de busca.

Guardar apenas a posição corrente necessária para disponibilidade. Durante viagem ativa, armazenar atualizações necessárias a segurança/operação; definir prazo de retenção, agregação e exclusão com a responsável de privacidade antes de piloto. Não copiar coordenadas para logs, analytics ou fila se um id de viagem for suficiente.

## Migrações e papéis

- Habilitar PostGIS em migração controlada, não por comportamento implícito da imagem.
- Separar owner/migrator, aplicação runtime, worker e leitura administrativa; credenciais diferentes e privilégio mínimo.
- Aplicar migrations com lock e trilha de versão. Não executar schema sync automático em produção.
- Preservar compatibilidade com versões da API durante rollouts; usar expansão, deploy e contração para alterações grandes.
- Backup com PITR e ensaio de restauração são requisito de produção; parâmetros RPO/RTO ainda pendentes.
