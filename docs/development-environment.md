# Inventário do ambiente

**Data da verificação:** 2026-11-25

**Workspace:** Windows, x64

**Escopo:** inspeção local e leitura. Nenhuma ferramenta foi instalada e nenhuma variável persistente foi alterada.

## Ferramentas disponíveis

| Ferramenta | Encontrada | Versão/estado observado |
| --- | --- | --- |
| Sistema operacional | Sim | Registro reporta Windows 10 Pro, 26H2, build 26300.9974, x64. Consulta CIM foi bloqueada pelo ambiente. |
| Node.js | Sim | 24.21.0 |
| npm | Sim | 11.19.0 |
| pnpm | Sim | 11.25.0 |
| Corepack | Sim | 0.36.0 |
| Git | Sim | 2.56.0.windows.2 |
| GitHub CLI | Não | gh não encontrado; autenticação GitHub não confirmada. |
| GitHub pela rede | Sim | Requisições HEAD a github.com e api.github.com responderam HTTP 200. |
| Docker CLI | Sim | 29.8.2 |
| Docker Compose | Sim | plugin 5.5.1 |
| Docker Desktop | Sim | Binários/plugins presentes; daemon Linux não estava ativo e não foi iniciado. |
| Java | Sim | Temurin OpenJDK 25.0.4 LTS. React Native recomenda JDK 17 para Android; a versão atual pode falhar com Gradle. |
| Android Studio | Sim | ProductVersion 262.9437.185.0-AI. |
| Android SDK | Sim | Em %USERPROFILE%\AppData\Local\Android\Sdk. AVD/emulator e adb presentes. |
| Android SDK Platform | Parcial | Plataformas 36, 36.1 e 37.0; imagens de sistema 37.0 e 37.2; build-tools 35.0.0 e 36.0.0. |
| Android SDK Command-line Tools | Não localizado | sdkmanager/cmdline-tools/latest ausentes. |
| Variáveis Android | Não | ANDROID_HOME e ANDROID_SDK_ROOT não definidos na sessão; adb não consta no PATH. |
| Dispositivo Android ativo | Não | Nenhum device listado durante a inspeção. O adb server temporário iniciado pelo comando de consulta foi encerrado em seguida. |
| Xcode / xcodebuild | Não aplicável/ausente | O host é Windows. Build iOS nativo local exige macOS com Xcode; ambiente remoto de build pode ser avaliado depois. |
| Maestro CLI | Não localizado | Deve ser instalado/configurado após decisão sobre ambiente Android/iOS de execução. |

O React Native recomenda JDK 17 e Android SDK Platform 35 + Build Tools 36 para a configuração de referência atual. O baseline Expo SDK 58 requer compileSdk 37, que aparece no SDK instalado. Confirmar compatibilidade do Gradle/JDK e os pacotes exatos na Fase 1.

## Baseline de projeto recomendado

As versões abaixo foram conferidas em documentação oficial ou releases dos projetos em 2026-11-25. São baseline de compatibilidade; os patches exatos devem ser fixados no lockfile da Fase 1.

| Área | Baseline |
| --- | --- |
| Node.js | 24 LTS; usar 24.21.0, já instalado. O limite >=24.15.0 atende ao gerador NestJS 12 e às ferramentas E2E. |
| pnpm | 11.25.0, já instalado e fixado em package.json. pnpm 11 suporta Node 24. |
| Turborepo | 2.11.13 estável fixado no manifesto raiz. |
| TypeScript | Linha 6.0, fixada por faixa patch/minor no manifesto raiz. NestJS 12 CLI requer TypeScript 6. |
| Mobile | Expo SDK 58, React Native 0.88 e React 19.3.0. A combinação de dependências nativas deve seguir Expo. |
| Backend | NestJS 12.x, com Node 24. |
| Admin e site | Next.js 16.x. |
| Dados espaciais | PostgreSQL 18 e PostGIS 3.7. |
| Cache/filas | Redis 8.2; BullMQ requer Redis 6.2 ou superior. |
| Teste unitário | Jest 30.5; Expo SDK 58 requer Jest 30 em jest-expo. |
| API | Supertest; versão será fixada junto à configuração do runner NestJS na Fase 1. |
| Web E2E | Playwright 1.65. |
| Mobile E2E | Maestro; fixar release da CLI quando o pipeline e os dispositivos forem definidos. |

Ferramentas, dependências de app, lockfile e instalação de pacotes estão pendentes. As únicas dependências npm declaradas no manifesto raiz são Turbo e TypeScript; elas ainda não estão instaladas.

## Git e GitHub

- O repositório local usa o branch main e origin aponta para https://github.com/WallaceM2/Movy.git.
- O remoto foi confirmado vazio, sem refs e com size 0.
- GitHub responde pela rede. gh não está instalado e o Git Credential Manager recebeu acesso negado ao listar credenciais; autorização de escrita ainda será confirmada no primeiro push.
- Não enviar arquivos. Após a aprovação, criar repositório privado no GitHub e conectar origin; manter a pasta local como única cópia até esse passo ser autorizado.

## Pendências de configuração da máquina

Estas ações não foram realizadas porque alteram o ambiente e exigem autorização prévia:

1. Adicionar Android SDK Command-line Tools e definir ANDROID_HOME/ANDROID_SDK_ROOT e PATH.
2. Instalar/selecionar JDK 17 para React Native/Gradle.
3. Iniciar Docker Desktop quando for executar os serviços locais.
4. Confirmar um Mac/Xcode ou serviço remoto de build/teste para iOS.
5. Instalar Maestro CLI e garantir dispositivo/emulador compatível.

## Verificações compatíveis

- Node executou o verificador da estrutura monorepo.
- JSON dos manifests e configuração Turbo foi analisado.
- Compose foi validado sintaticamente usando somente valores fictícios do arquivo de exemplo, sem iniciar containers ou baixar imagens.
- Não foram instaladas dependências, iniciados serviços persistentes, conectados bancos ou executados testes de produto.

## Fontes oficiais

- [Node.js release schedule](https://nodejs.org/en/about/previous-releases)
- [pnpm installation e compatibilidade](https://pnpm.io/installation)
- [Expo SDK 58](https://expo.dev/sdk/58)
- [NestJS version compatibility](https://docs.nestjs.com/faq/versions)
- [Next.js support policy](https://nextjs.org/support-policy)
- [PostgreSQL versioning](https://www.postgresql.org/support/versioning/)
- [PostGIS compatibility](https://www.postgis.net/development/compatibility/)
- [Redis release lifecycle](https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/)
- [BullMQ Redis support](https://docs.bullmq.io/quick-start)
- [Jest versions](https://jestjs.io/versions)
- [Playwright release notes](https://playwright.dev/docs/release-notes)
- [React Native Android environment](https://reactnative.dev/docs/set-up-your-environment)
