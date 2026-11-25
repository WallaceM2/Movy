# Status do projeto

**Atualizado em:** 2026-11-25

**Fase:** 1 — Fundação do Backend

**Situação:** aprovada em 2026-11-25; implementação em andamento.

## Concluído nesta fase

- Inventário de sistema operacional e ferramentas disponíveis.
- Estrutura de monorepo pnpm/Turborepo com os dez workspaces solicitados.
- Compose local para PostgreSQL/PostGIS e Redis, sem inicializar containers.
- Arquitetura modular, política de segurança e modelo conceitual de dados.
- Estratégia financeira baseada em ledger de partidas dobradas imutável.
- Documentos iniciais e verificador da estrutura com Node.js nativo.

## Não iniciado

- Funcionalidades ou telas.
- Dependências das aplicações e arquivo de lock.
- Migrações ou conexão com banco de dados.
- Autenticação integrada, comunicação em tempo real, jobs ou pagamentos.
- Pipeline CI/CD, infraestrutura de produção ou integração com provedor externo.

## Estado de Git e GitHub

- Repositório GitHub oficial encontrado vazio; remote origin configurado e branch local alinhado a main.
- Autenticação de escrita ainda não foi confirmada; a listagem do Git Credential Manager foi bloqueada pelo ambiente.
- GitHub CLI (gh) não está instalado.
- A varredura local não encontrou credenciais reais, tokens, chaves privadas ou dados pessoais.
- O template com senha fictícia anterior está ignorado pelo Git; o template publicado contém o campo de senha vazio.

## Bloqueios e pendências

- Docker Desktop está instalado, mas o daemon não estava ativo durante a inspeção.
- Android Studio e SDK estão presentes; faltam ferramentas de linha de comando do SDK e variáveis de ambiente Android.
- O JDK instalado é 25; a documentação do React Native recomenda JDK 17.
- Xcode não está disponível neste host Windows; builds nativos locais para iOS exigirão macOS.
- Definir política de backup/RPO/RTO, hospedagem, identidade, provedores de mapa/mensageria e requisitos comerciais antes de produção.

## Próximo marco

Concluir API, persistência, autenticação, autorização, auditoria, filas e ledger; validar integrações com PostgreSQL/PostGIS e Redis quando o Docker daemon puder ser iniciado com autorização.
