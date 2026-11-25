# Segurança e privacidade

Esta política inicial usa OWASP ASVS 5.0 para web/API, OWASP API Security Top 10 2023 para riscos de API e a linha estável documentada OWASP MASVS/MASTG para mobile. Revisar a versão vigente e adaptar controles antes de cada lançamento.

## Ameaças prioritárias

- Sequestro ou abuso de conta, recuperação de conta e sessões em dispositivos perdidos.
- Acesso a viagens, documentos ou localização por IDOR/BOLA ou conta interna excessivamente privilegiada.
- Manipulação de preço, estado da viagem, saldo, reembolso ou mensagens repetidas.
- Vazamento de coordenadas e documentos por logs, telemetria, backups ou suporte.
- Abuso de APIs públicas, automação, enumeração de contas, fraude e negação de serviço.
- Segredos de ambiente, cadeia de dependências, imagem/container vulnerável e ação administrativa não rastreável.

## Autenticação e sessões

- Decidir formalmente o provedor e os métodos de login antes de implementar. Não colocar segredo compartilhado dentro do app móvel; se OIDC for adotado, usar Authorization Code com PKCE para o cliente público.
- Se houver senha, armazenar apenas hash adaptativo Argon2id com salt individual e parâmetros atualizados conforme OWASP; nunca criptografia reversível ou texto simples.
- Access token curto; refresh token aleatório e opaco, salvo somente como hash/verificador no servidor, rotacionado a cada uso e revogável por sessão. Reutilização revoga a família de tokens e gera alerta.
- App usa Keychain/Keystore por meio de armazenamento seguro nativo. Web usa cookie Secure, HttpOnly, SameSite e defesa CSRF adequada ao fluxo.
- Sessões expiram no servidor, fazem rotação após autenticação/reautenticação e suportam encerramento remoto.
- Painel administrativo exige MFA resistente a phishing quando disponível, reautenticação para ação de alto risco e prazo de sessão menor.
- Respostas de login e recuperação não revelam se telefone/e-mail existe; limites e espera progressiva reduzem enumeração e brute force.

## Autorização

- Negar por padrão. RBAC concede capacidade geral, enquanto cada endpoint valida titularidade, papel, cidade/área, vínculo à viagem e estado do recurso.
- Separar papéis de passageiro, motorista, suporte, operador e administrador. Elevação é explícita, temporária quando possível e auditada.
- Não confiar em role, preço, saldo, motorista, cidade, status ou coordenada enviada pelo cliente sem validação de domínio no servidor.
- A API administrativa usa a mesma camada de autorização e serviços de domínio; não existe bypass de banco pelo painel.

## API e aplicação

- Validar toda entrada com schemas allow-list, limites de tamanho, tipos, formatos e faixa numérica; usar queries parametrizadas.
- TLS moderno em todas as conexões públicas; HSTS no domínio web. Definir CORS para origens permitidas, CSP e cabeçalhos seguros.
- Rate limit por conta, IP e operação sensível; limitar paginação, payload, conexões e custo de busca geográfica.
- Chaves de idempotência para criação de viagens, transições financeiras e webhooks. Verificar assinatura, timestamp e replay dos webhooks quando forem introduzidos.
- Implementar proteção contra BOLA, atribuição em massa, SSRF, injeção, abuso de fluxo de negócio, scraping e consumo inseguro de serviços externos.
- Mensagens WebSocket têm autenticação, autorização por viagem, limites e validação de origem; nunca confiar que conhecer o id da sala seja autorização.
- Dependências nativas e npm são fixadas por lockfile e atualizadas por revisão; bloquear dependências vulneráveis relevantes antes de release.

## Criptografia e segredos

- Tráfego externo usa TLS. Banco, cache, backups e objetos persistentes usam criptografia gerenciada em repouso em ambiente implantado.
- Chaves de produção ficam em KMS/secret manager, com rotação, controle de acesso e auditoria. Dados de identificação que precisem busca podem usar hash determinístico separado e chaveado para pesquisa, mantendo o valor original cifrado quando necessário.
- Segredos não ficam em Git, app mobile, bundle web, imagem, log, issue ou documentação. Arquivos de ambiente locais entram no gitignore; arquivos de exemplo não contêm segredos reutilizáveis.
- No mínimo, separar chaves e credenciais entre desenvolvimento, homologação e produção. Nenhum segredo real foi criado nesta fase.

## Auditoria e observabilidade

- Registrar ator, ação, alvo, resultado, instante e request/trace id para alterações administrativas, autenticação relevante, estados de viagem e postagens financeiras.
- Trilha de auditoria é append-only no papel de runtime e protegida contra acesso indevido. A retenção e proteção contra adulteração serão definidas com a operação.
- Não registrar senhas, bearer tokens, refresh tokens, códigos OTP, dados de pagamento, documentos ou coordenadas exatas. Aplicar filtragem em logs, traces e erros.
- Alertar sobre falha repetida de login, reutilização de refresh token, alterações de papel, falha de balanceamento, reconciliação e fila com atraso.

## LGPD

- Mapear finalidade, categoria, base legal, controlador/operador, compartilhamentos, região e retenção de cada campo; consentimento não será assumido como base universal.
- Coletar localização somente quando necessário para a função claramente informada, solicitar permissão no momento correto e limitar o uso e retenção.
- Disponibilizar processo para confirmar tratamento, acesso, correção, portabilidade, oposição e exclusão/anonymização quando legalmente aplicável.
- Separar dados que precisam ser retidos por obrigação de dados que podem ser removidos; ledger financeiro imutável deve evitar PII e usar referência pseudonimizada.
- Manter inventário de tratamento, contratos com operadores, canal de privacidade, avaliação de risco/impacto e procedimentos de incidente.
- Antes de produção, validar bases legais, políticas, retenção e prazos de comunicação de incidentes com assessoria especializada. Esta documentação técnica não substitui parecer jurídico.

## Backup e recuperação

- Backups completos e incrementais com criptografia, acesso restrito, cópia fora da conta/região operacional e proteção contra exclusão/acesso indevido.
- PostgreSQL com recuperação ponto no tempo. Redis é cache/fila operacional; dados de negócio precisam sobreviver ao Redis e tarefas críticas precisam ser reconstruíveis.
- Definir RPO/RTO por serviço antes de produção e testar restauração regularmente em ambiente isolado.
- Backup só é considerado útil depois de uma restauração verificada, com checklist, métricas e responsável.
- Plano de resposta a incidentes inclui triagem, contenção, preservação de evidências, avaliação de impacto, comunicação interna e avaliação de notificação regulatória/titulares.

## Referências

- [OWASP ASVS 5.0](https://asvs.owasp.org/)
- [OWASP API Security Top 10 2023](https://api-security.owasp.org/editions/2023/en/0x00-header/)
- [OWASP Mobile Application Security](https://mas.owasp.org/)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [Lei Geral de Proteção de Dados](https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [ANPD — comunicação de incidentes](https://www.gov.br/anpd/pt-br/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis)
