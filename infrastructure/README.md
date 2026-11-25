# Infraestrutura local

O Compose fornece somente PostgreSQL com PostGIS e Redis para desenvolvimento. As portas ficam vinculadas a 127.0.0.1, e os dados persistem em volumes nomeados. O arquivo de exemplo contém valores fictícios, locais e não reutilizáveis.

Copie infrastructure/compose.env.template para infrastructure/.env.local, gere uma senha aleatória para o PostgreSQL nesse arquivo ignorado pelo Git e inicie os serviços com:

    docker compose --env-file infrastructure/.env.local -f infrastructure/compose.yaml up -d

Este comando não foi executado nesta fase porque o daemon Docker não estava ativo. O Compose não contém serviços de produção, credenciais reais, provedor financeiro ou aplicação.

PostgreSQL 18 e PostGIS 3.7 foram escolhidos por compatibilidade documentada. Para Redis, 8.2 é a linha de suporte estendido escolhida para estabilidade. BullMQ aceita Redis 6.2 ou superior.

Antes de produção, definir hospedagem, isolamento de rede, autenticação e TLS para Redis/PostgreSQL, gestão de segredos, monitoramento, política de backup e recuperação. Nunca publicar as portas destes serviços diretamente na internet.
