# Runner Pool

Mostra como as sessões do Claude Code nesta máquina dividem a CPU por meio do plugin runner-pool.

## Como funciona

O lado do daemon amostra este Mac e cada nó a cada cinco segundos enquanto os gráficos da tela estão sendo lidos, e a cada 30 segundos quando ninguém os lê há um minuto. Cada nó é lido por sua própria conexão ssh mantida aberta (cerca de 50 ms por leitura), de forma independente, então um nó lento ou inacessível não atrasa os outros.

O lado do daemon executa `runner-pool --status --json` e lê o log de execuções que o runner-pool mantém em `~/.cache/runner-pool/runs.jsonl`, a cada cinco segundos enquanto a tela está aberta e a cada 15 segundos só para a linha da barra lateral; leituras dentro de três segundos compartilham uma única execução.

## Configuração

Precisa do plugin runner-pool do Claude Code, do awesome-claude-harness, na máquina do daemon (macOS ou Linux).

Nós são os outros computadores para onde o runner-pool envia as verificações grandes, em qualquer quantidade: um desktop e dois notebooks podem estar conectados ao mesmo tempo. Eles ficam listados em `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` aponta para outro lugar), um por linha no formato `<host ssh> [slots=N] [workers=N]`; `runner-pool --add-node <host ssh>` adiciona um. O plugin lê esse arquivo de novo a cada amostra, então um nó adicionado ou removido aparece sem reiniciar.

## O que mostra

No idioma do app: English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch ou Français. Passe o mouse sobre uma barra ou vaga (toque, em telas sensíveis ao toque) para ver o projeto, o comando, a espera, o tempo de execução e o resultado.

- Uma frase no topo dizendo o que importa agora, como execuções em espera enquanto há vagas livres nos nós, ou qual nó não está respondendo.
- Quatro números: em execução, em espera, a espera típica e a parcela das execuções feitas nos nós na última hora.
- O painel deste Mac: CPU, memória, swap e disco agora (toque em um deles para ver barras por núcleo, o detalhamento da memória, o swap ou o volume), as vagas de verificação preenchidas pelas execuções que as ocupam, e CPU e memória ao longo de 3 minutos, 15 minutos ou uma hora. Apontar para um gráfico move uma linha-guia por todos eles, com os valores daquele momento.
- Um cartão compacto por nó, pelo seu host ssh, até quatro por linha (um no celular): a saúde dele, CPU e memória agora, as vagas de verificação (passe o mouse sobre uma vaga para ver a execução; clique com o botão direito ou segure para cancelar ou parar) e a CPU no intervalo escolhido; um nó que não responde avisa isso. Pressione um cartão para abrir o painel completo desse nó, como o deste Mac, abaixo da linha dele; pressione de novo para fechar. Um único nó abre sozinho.
- A fila em ordem, a espera de cada execução como uma barra, e quando ela deve começar: uma faixa provável a partir do tempo que as execuções à frente costumam levar (o mesmo comando naquele projeto, senão o mesmo tipo ali, senão o mesmo tipo em qualquer lugar) e de quais tokens e vagas de nó liberam primeiro, contando as vagas de todos os nós que respondem como um único conjunto. Uma vaga em execução mostra o tempo restante do mesmo modo; passe o mouse para ver em que a estimativa se baseia. Uma faixa fina na base de uma vaga em execução mostra o quanto já avançou: cheia quando a saída do comando informa (a porcentagem do pytest, ou os arquivos de teste concluídos do vitest em relação aos arquivos que a execução cobre, lidos do arquivo em que o comando grava a saída), e esmaecida quando é só o tempo decorrido em relação ao tempo habitual. Em uma execução do vitest, o runner-pool adiciona um reporter silencioso próprio ao lado dos reporters da execução, que conta os arquivos de teste concluídos seja qual for o reporter que a sessão vê; uma execução cujos reporters ele não consegue identificar (a configuração os define, ou ela começa por pnpm ou yarn) mostra a faixa baseada no tempo.
- Os últimos quinze minutos por máquina: uma linha pontilhada para a espera de cada execução, depois uma barra para a execução, com borda vermelha quando falhou.
- Clique com o botão direito ou segure uma execução em espera na fila (ou o botão ⋯ dela) para cancelá-la, ou uma vaga em execução para pará-la; os dois pedem confirmação duas vezes. O plugin verifica de novo nesse momento que o processo ainda é aquela execução, é seu e é um wrapper do runner-pool antes de enviar qualquer coisa.

A aba Execuções lê o log inteiro de execuções (até uma semana) a cada 30 segundos enquanto está aberta:

- Filtros por máquina (este Mac ou qualquer nó), tipo, resultado e projeto, e uma busca por comando, projeto e nota; todos os gráficos e listas os seguem.
- Execuções por intervalo de tempo divididas por máquina (este Mac em cinza, cada nó em sua própria cor, na ordem do arquivo de nós), a espera p50 e p90, e as falhas, com uma única linha-guia atravessando os três gráficos.
- Tempo de execução e espera por tipo e por projeto (ordenáveis), e as maiores esperas.
- Todas as execuções em uma tabela ordenável; pressione uma para ver o comando completo registrado, a pasta, a nota e os tempos, e copiar o comando.

O histórico de dez minutos é mantido pelo daemon a partir das leituras, então começa vazio depois de uma reinicialização.

A aba Processos mostra os processos deste Mac ou de um nó (escolhido pelo host ssh), lidos a cada cinco segundos enquanto a aba está aberta:

- Quem está usando a CPU e a memória, em duas barras divididas por agente do Paseo (o `PASEO_AGENT_ID` no ambiente de um processo ou do pai dele; só esse id é lido), execução do runner-pool (o tipo e o projeto, e o agente que a iniciou), Paseo, o sistema operacional e o resto. Passe o mouse sobre uma parte para ver seus principais processos; pressione-a para filtrar a tabela.
- Os processos: colunas ordenáveis, busca por nome, comando ou PID, chips de filtro, 50 linhas por vez.
- O menu de um processo (pressionar, clicar com o botão direito ou toque longo): o que ele é (de quem é, se está iniciando, em um pico, ocupado o tempo todo ou segurando memória, e se saiu da árvore do seu agente), parar com TERM e forçar a parada com KILL depois que o TERM foi ignorado. Cada um pede confirmação; o próprio Paseo, o sistema e os processos de outros usuários não podem ser parados. O daemon verifica de novo, nesse momento, que o PID ainda é o mesmo processo.
- Uma execução cujo wrapper do runner-pool já encerrou, mas cujos processos de teste ou build continuam rodando, aparece como sobra, com um botão que os para.

A aba Portas e serviços mostra o que escuta neste Mac ou em um nó, lido a cada cinco segundos enquanto a aba está aberta:

- Apps em execução: cada processo que escuta, agrupado por quem ele atende (agente, execução do runner-pool, contêiner, Paseo, o sistema), com suas portas como chips coloridos conforme quem consegue alcançá-las (todas as interfaces, uma interface ou só esta máquina).
- Todas as portas em uma tabela ordenável com busca e filtro de escopo; as conexões IPv4 e IPv6 de um mesmo processo formam uma única linha. A porta publicada de um contêiner indica o contêiner; uma porta que o runner-pool encaminha por ssh entre este Mac e um nó aparece marcada dos dois lados.
- O menu de uma porta: abrir ou copiar `localhost:<port>`, o que é o processo, e pará-lo, com a mesma confirmação e as mesmas verificações da aba Processos.

A aba Docker mostra os contêineres, o uso de disco e as imagens deste Mac ou de um nó, a cada dez segundos enquanto está aberta:

- Contêineres agrupados por projeto do compose (os do Testcontainers e os iniciados à mão ficam à parte), com estado, imagem, portas publicadas (pressione uma para vê-la em Portas), CPU, memória e tempo ativo.
- O menu de um contêiner: logs (últimas 200 linhas, copiar, atualizar), iniciar, parar, reiniciar, remover um que esteja parado; o daemon verifica nesse momento que o id ainda nomeia o contêiner que você viu.
- Uso de disco por tipo com o que é recuperável, remoção de contêineres parados ou de imagens sem tag, e as imagens por tamanho com as sem tag sinalizadas. Os volumes nunca são tocados e nada executa `prune -a`.
- Quando o engine está parado neste Mac, um botão abre o Docker, o OrbStack ou o Rancher Desktop, o que estiver instalado. O `docker` é procurado no PATH e nos locais de instalação habituais.

Ele só lê arquivos locais e executa o runner-pool, `ps`, `lsof`, `ss` e `docker`; não envia nada para lugar nenhum, e só envia sinais a uma execução que você cancela ou para, ou a um processo que você para. Verificar um nó abre uma conexão ssh com ele, que também leva os sinais de parada que você confirma; ele só se conecta aos hosts do arquivo de nós.
