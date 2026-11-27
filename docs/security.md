# Segurança e privacidade

Esta política inicial usa OWASP ASVS 5.0 para web/API, OWASP API Security Top 10 2023 para riscos de API e OWASP MASVS/MASTG para mobile. A aplicação móvel ainda não foi implementada. Revisar a versão vigente e adaptar controles antes de cada lançamento.

## Implementado na Fase 1

- API e CLI de migration exigem `NODE_ENV` explícito e validam configuração antes de abrir conexões. Em produção, ambas exigem TLS do PostgreSQL e rejeitam opções SSL/TLS na query de `DATABASE_URL`; a montagem compartilhada entrega ao construtor do pool `ssl: { rejectUnauthorized: true }`. A validação também rejeita escapes percentuais malformados na query. Testes unitários observam as opções recebidas pelo `pg.Pool` sem abrir conexão; não houve handshake TLS real nem validação de certificado contra um servidor. A API também exige TLS e senha Redis com pelo menos 32 caracteres. Nenhum mecanismo de autenticação gerenciada de Redis está integrado. Erros de validação mostram nomes de variáveis e tipos de erro, nunca valores. JSON e form bodies da API têm limite de 16 KiB. DTOs transformam/allow-list campos e rejeitam extras.
- Senhas são armazenadas com Argon2id. Não há cadastro/recuperação pública; contas de teste ou operação são provisionadas fora de endpoint público.
- Access JWT expira em 15 minutos por padrão e inclui usuário e sessão. Cada chamada protegida confere sessão ativa e conta ativa no PostgreSQL.
- Refresh token aleatório tem 256 bits, é armazenado somente como SHA-256, tem uso único e rotação. Reutilização de um token consumido revoga a sessão e sua família.
- Limite de login é distribuído pelo Redis: até 10 tentativas por identidade e 30 por IP em 15 minutos. Redis indisponível bloqueia tentativas de autenticação com erro temporário; chaves são HMAC para não expor e-mails/IPs no Redis.
- Papéis/permissões e guard de autorização existem no backend. `/auth/me` e `/auth/logout` exigem autenticação com `JwtAuthGuard` e passam pelo `PermissionsGuard`, mas não declaram `@RequirePermissions`, pois atuam somente sobre a conta/sessão autenticada e não exigem capacidade funcional separada. O guard permite rotas sem metadados de permissão; isso não constitui autorização suficiente para uma rota de domínio. Toda nova rota de domínio deve declarar autenticação, `@RequirePermissions('permission:code')` e checagens de titularidade/escopo no serviço. A migration cria papéis base, mas não atribui papel privilegiado a usuário; provisionamento de administrador continua pendente.
- Auditoria é inserida na mesma transação das operações de sessão e triggers recusam UPDATE/DELETE em `audit_events`.
- Pino redige Authorization, cookies, senha, refresh token, URL e query; a aplicação não registra corpo de login. O filtro global de 5xx não reflete mensagens internas e não serializa erro do driver/SQL/parâmetros; o log limita-se a nome de erro validado e SQLSTATE com formato conhecido.
- Swagger/OpenAPI fica desabilitado em produção. `SWAGGER_ENABLED=true` é rejeitado em produção; fora dela, a documentação fica habilitada por padrão e pode ser desabilitada explicitamente.
- O worker agenda revogação de sessões expiradas a cada cinco minutos com retry/backoff e chave de idempotência persistida.
- Outbox mantém evento/payload imutáveis, reivindicação com lease, job ID estável, retry/dead-letter limitado, reconciliação periódica de jobs ausentes e efeito do consumidor na mesma transação do marcador de idempotência.

Esses controles são fundação técnica. Os testes de integração de autenticação/RBAC/rate limit/outbox foram executados com PostgreSQL/PostGIS e Redis reais (6 suítes, 28 testes aprovados no Ciclo 05). MFA administrativo, provisionamento seguro e processo de resposta operacional ainda faltam.

## Ameaças prioritárias

- Sequestro ou abuso de conta, recuperação de conta e sessões em dispositivos perdidos.
- Acesso a viagens, documentos ou localização por IDOR/BOLA ou conta interna excessivamente privilegiada.
- Manipulação de preço, estado da viagem, saldo, reembolso ou mensagens repetidas.
- Vazamento de coordenadas e documentos por logs, telemetria, backups ou suporte.
- Abuso de APIs públicas, automação, enumeração de contas, fraude e negação de serviço.
- Segredos de ambiente, cadeia de dependências, imagem/container vulnerável e ação administrativa não rastreável.

## Autenticação e sessões

- O login atual usa e-mail e senha na API local; não existe provedor de identidade externo. Se OIDC for adotado no futuro, usar Authorization Code com PKCE para clientes públicos e não distribuir segredo no app móvel.
- Senhas usam Argon2id com salt individual; parâmetros atuais são 64 MiB, 3 iterações e paralelismo 1. Reavaliar custo em hardware representativo e calibrar sem reduzir o mínimo de segurança aprovado.
- Access token HS256 curto; refresh token aleatório e opaco, salvo somente como hash/verificador no servidor, rotacionado a cada uso e revogável por sessão. Reutilização ou conta inativa revoga a sessão/família e gera auditoria/log sem token.
- O endpoint refresh devolve a nova dupla de tokens para o cliente autenticado. Aplicações móveis deverão armazenar refresh token em Keychain/Keystore; aplicações web devem usar um BFF e sessão HttpOnly, sem persistir tokens em localStorage.
- Sessões expiram no servidor, fazem rotação após autenticação/reautenticação e suportam encerramento remoto.
- MFA, recuperação de conta e verificação de identidade ainda não foram implementadas; não expor o painel administrativo até esses fluxos e o provisionamento inicial estarem aprovados.
- Respostas de login não distinguem conta ausente, senha incorreta ou conta inativa; limites distribuídos reduzem enumeração e brute force.

## Autorização

- Negar por padrão. RBAC concede capacidade geral, enquanto cada endpoint valida titularidade, papel, cidade/área, vínculo à viagem e estado do recurso.
- O comportamento atual do `PermissionsGuard` é permissivo quando a rota não declara permissões. `/auth/me` e `/auth/logout` são exceções autocentradas: exigem os dois guards, mas não usam `@RequirePermissions(...)`; não executam operações sobre recursos de terceiros. Em uma nova rota de domínio, a autenticação precisa ser anexada explicitamente, `@RequirePermissions(...)` precisa declarar a capacidade funcional e o serviço precisa validar titularidade/escopo do recurso. Testes HTTP exercitam o contrato atual. Até existir um mecanismo global de negação por padrão, ausência de metadados nunca deve ser tratada como autorização adequada para domínio.
- A autorização por recurso ainda não foi definida. Ela deve ser decidida antes de implementar domínios de usuários, motoristas, viagens ou pagamentos; não inferir titularidade ou escopo a partir de IDs fornecidos pelo cliente.
- Separar papéis de passageiro, motorista, suporte, operador e administrador. Elevação é explícita, temporária quando possível e auditada.
- Não confiar em role, preço, saldo, motorista, cidade, status ou coordenada enviada pelo cliente sem validação de domínio no servidor.
- A API administrativa usa a mesma camada de autorização e serviços de domínio; não existe bypass de banco pelo painel.

## API e aplicação

- Validar toda entrada com schemas allow-list, limites de tamanho, tipos, formatos e faixa numérica; usar queries parametrizadas.
- TLS moderno em todas as conexões públicas e entre API/PostgreSQL/Redis em produção; a configuração rejeita `DATABASE_SSL=false`, `REDIS_TLS=false` ou ausência de senha Redis nesse ambiente. `DATABASE_URL` não pode conter os parâmetros `ssl`, `sslmode`, `sslcert`, `sslkey`, `sslrootcert`, `sslnegotiation` ou `uselibpqcompat`; nomes são comparados sem distinção de caixa após decodificação da query, e escapes percentuais malformados são rejeitados. A API e a CLI usam a mesma montagem de opções; o teste verifica `rejectUnauthorized: true` no objeto recebido pelo construtor do pool TypeORM/`pg`. Isso não substitui um handshake TLS e uma validação de certificado em integração. CORS em produção aceita somente origens HTTPS explícitas; wildcard, duplicatas e origens com caminho são rejeitadas. HTTP é aceito apenas para `localhost`, loopback IPv4 ou IPv6 em desenvolvimento/teste. HSTS será configurado no domínio web quando ele existir. API usa Helmet e CORS allow-list.
- Rate limit por conta, IP e operação sensível; limitar paginação, payload, conexões e custo de busca geográfica.
- Chaves de idempotência para criação de viagens, transições financeiras e webhooks. Verificar assinatura, timestamp e replay dos webhooks quando forem introduzidos.
- Implementar proteção contra BOLA, atribuição em massa, SSRF, injeção, abuso de fluxo de negócio, scraping e consumo inseguro de serviços externos.
- Mensagens WebSocket têm autenticação, autorização por viagem, limites e validação de origem; nunca confiar que conhecer o id da sala seja autorização.
- Dependências nativas e npm são fixadas por lockfile e atualizadas por revisão; bloquear dependências vulneráveis relevantes antes de release.
- CI mantém auditoria separada de dependências de produção (`pnpm audit --prod`) e auditoria completa do lockfile (`pnpm audit`), incluindo ferramentas de desenvolvimento. Manter overrides transitivos revisados quando Jest atualizar suas faixas; não suprimir advisories sem justificativa documentada.
- A varredura de padrões de alta confiança do Ciclo 05 não encontrou token GitHub, chave de nuvem, PEM ou JWT literal nos arquivos de trabalho ou histórico acessível; nenhum arquivo `.env` está rastreado. Esse tipo de busca não substitui scanner especializado; Gitleaks não faz parte da toolchain atual.

## Criptografia e segredos

- Tráfego externo usa TLS. Banco, cache, backups e objetos persistentes usam criptografia gerenciada em repouso em ambiente implantado.
- Chaves de produção ficam em KMS/secret manager, com rotação, controle de acesso e auditoria. Dados de identificação que precisem busca podem usar hash determinístico separado e chaveado para pesquisa, mantendo o valor original cifrado quando necessário.
- Segredos não ficam em Git, app mobile, bundle web, imagem, log, issue ou documentação. Arquivos de ambiente locais entram no gitignore; templates acompanhados pelo repositório deixam valores secretos em branco.
- No mínimo, separar chaves e credenciais entre desenvolvimento, homologação e produção. Nenhum segredo real foi criado nesta fase.

## Auditoria e observabilidade

- Registrar ator, ação, alvo, resultado, instante e request/trace id para alterações administrativas, autenticação relevante, estados de viagem e postagens financeiras.
- Trilha de auditoria tem trigger append-only no schema. Separar owner/migrator e runtime com privilégios mínimos em produção; triggers não substituem controle de permissões do banco. Retenção e cópia inviolável serão definidas com a operação.
- Não registrar senhas, bearer tokens, refresh tokens, códigos OTP, dados de pagamento, documentos ou coordenadas exatas. Aplicar filtragem em logs, traces e erros.
- Alertar sobre falha repetida de login, reutilização de refresh token, alterações de papel, falha de balanceamento, reconciliação e fila com atraso.

## LGPD

- Mapear finalidade, categoria, base legal, controlador/operador, compartilhamentos, região e retenção de cada campo; consentimento não será assumido como base universal.
- Coletar localização somente quando necessário para a função claramente informada, solicitar permissão no momento correto e limitar o uso e retenção.
- Disponibilizar processo para confirmar tratamento, acesso, correção, portabilidade, oposição e exclusão/anonimização quando legalmente aplicável.
- Separar dados que precisam ser retidos por obrigação de dados que podem ser removidos; ledger financeiro imutável deve evitar PII e usar referência pseudonimizada.
- Manter inventário de tratamento, contratos com operadores, canal de privacidade, avaliação de risco/impacto e procedimentos de incidente.
- Antes de produção, validar bases legais, políticas, retenção e prazos de comunicação de incidentes com assessoria especializada. Esta documentação técnica não substitui parecer jurídico.

## Backup e recuperação

- Nenhum backup operacional foi configurado nesta fase. Antes de produção, configurar backups completos/incrementais com criptografia, acesso restrito, cópia fora da conta/região operacional e proteção contra exclusão/acesso indevido.
- PostgreSQL com recuperação ponto no tempo. Redis é cache/fila operacional; dados de negócio precisam sobreviver ao Redis e tarefas críticas precisam ser reconstruíveis.
- Definir RPO/RTO por serviço antes de produção e testar restauração regularmente em ambiente isolado.
- Backup só é considerado útil depois de uma restauração verificada, com checklist, métricas e responsável.
- Plano de resposta a incidentes inclui triagem, contenção, preservação de evidências, avaliação de impacto, comunicação interna e avaliação de notificação regulatória/titulares.

## Configuração de desenvolvimento

- Use `.env.example` e `infrastructure/compose.env.template` como modelos; gere valores locais e mantenha arquivos preenchidos fora do Git.
- A validação exige `NODE_ENV=development`, `test` ou `production`; não assume silenciosamente desenvolvimento. `.env.example` declara explicitamente `development`.
- Os serviços locais podem usar Redis sem senha somente em desenvolvimento/teste. Produção exige senha com pelo menos 32 caracteres e TLS; autenticação gerenciada não está integrada.

## Referências

- [OWASP ASVS 5.0](https://asvs.owasp.org/)
- [OWASP API Security Top 10 2023](https://api-security.owasp.org/editions/2023/en/0x00-header/)
- [OWASP Mobile Application Security](https://mas.owasp.org/)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [Lei Geral de Proteção de Dados](https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [ANPD — comunicação de incidentes](https://www.gov.br/anpd/pt-br/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis)
- [Docker Desktop security announcements](https://docs.docker.com/security/security-announcements/)
- [Docker Desktop release notes](https://docs.docker.com/desktop/release-notes/)
