# Runner Pool

Quando várias sessões do Claude Code rodam testes, verificações de tipos e builds ao mesmo tempo, cada uma pega todos os núcleos que consegue: o computador trava, os testes estouram o tempo e as sessões tentam de novo, o que piora tudo. O plugin do Claude Code runner-pool resolve isso colocando esses comandos em fila para que dividam os núcleos e enviando as verificações grandes para outros computadores que você acessa por ssh (os nós).

Este plugin mostra essa divisão no Paseo: quais execuções ocupam as vagas de verificação neste Mac e em cada nó, o que espera na fila e quando deve começar, e como foram as execuções na última semana. As abas Processos, Portas e serviços e Docker, e a CPU e a memória deste Mac, funcionam também sem o runner-pool.

![A visão geral: duas execuções esperando, as vagas e gráficos deste Mac, dois nós com as vagas cheias e a fila com quando cada execução deve começar](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/overview.png)

## Configuração

- O plugin do Claude Code [runner-pool](https://github.com/SummerRiversound/awesome-claude-harness/tree/main/plugins/runner-pool) na máquina que roda o daemon do Paseo, com Python 3. A configuração dele aumenta o limite de tempo do Bash do Claude Code (`BASH_MAX_TIMEOUT_MS`) para que uma execução na fila possa esperar e ainda terminar.
- O daemon do Paseo no macOS. Os nós rodam Linux.
- Ele coloca em fila o que as sessões do Claude Code executam, por meio de um hook do Claude Code. Comandos de outros agentes, como o Codex, não passam pela fila, mas aparecem na aba Processos.
- O plugin procura o runner-pool no cache de plugins do Claude Code (em `CLAUDE_CONFIG_DIR` quando definido, senão em `~/.claude`) ou no PATH. Se você instalou em outro lugar, defina `RUNNER_POOL_BIN` com o caminho. Sem encontrá-lo, a visão geral explica como obtê-lo e onde procurou.
- Os nós ficam em `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` aponta para outro lugar), um por linha como `<host ssh> [slots=N] [workers=N]`; `runner-pool --add-node <host ssh>` adiciona um. O plugin relê esse arquivo a cada amostra, então um nó adicionado ou removido aparece sem reiniciar.

## O que mostra

Tudo no idioma do app: English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch ou Français. Passe o ponteiro sobre uma barra ou vaga (ou toque nela) para ver projeto, comando, espera, tempo de execução e resultado.

**Visão geral**

- Uma frase no topo dizendo o que importa agora, como execuções esperando enquanto há vagas livres nos nós ou qual nó não responde, com a espera típica e a parcela de execuções nos nós na última hora.
- Este Mac: CPU, memória, swap e disco agora (toque em um para ver barras por núcleo, a divisão da memória, o swap ou o volume), as vagas ocupadas pelas execuções que as seguram e a CPU e a memória em 3 minutos, 15 minutos ou uma hora.
- Um cartão por nó: estado, CPU e memória, vagas e CPU no período escolhido. Toque em um cartão para abrir o painel completo desse nó.
- A fila em ordem, quanto cada execução já esperou e quando deve começar: um intervalo baseado em quanto as execuções à frente costumam levar e em quais vagas liberam primeiro. Uma vaga em execução mostra o tempo restante do mesmo jeito, e uma faixa fina mostra quanto já andou (pela porcentagem do pytest ou pelos arquivos de teste concluídos do vitest quando a saída informa, senão pelo tempo habitual).
- Os últimos quinze minutos por máquina: uma linha pontilhada para a espera de cada execução e uma barra para a execução, com borda vermelha quando falhou.
- Clique com o botão direito ou segure uma execução na fila para cancelá-la, ou uma vaga em execução para pará-la. Ambos pedem confirmação duas vezes, e o plugin confere de novo que o processo ainda é aquela execução, é seu e é um wrapper do runner-pool antes de enviar qualquer coisa.

**Execuções**: o log inteiro (até uma semana), com filtros por máquina, tipo, resultado e projeto e uma busca no comando, projeto e nota. Execuções por faixa de tempo e máquina, espera p50 e p90, falhas, tempo de execução e espera por tipo e por projeto, as esperas mais longas e cada execução em uma tabela ordenável com o comando completo.

![A aba Execuções: execuções por meia hora e máquina, esperas e falhas, depois por tipo, por projeto e as esperas mais longas](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/runs.png)

**Processos**: quem usa a CPU e a memória deste Mac ou de um nó, dividido por agente do Paseo (o `PASEO_AGENT_ID` no ambiente do processo ou do pai; só esse id é lido), execução do runner-pool, Paseo, o sistema e o resto. O menu de um processo diz o que ele é e pode pará-lo (TERM, e KILL se o TERM foi ignorado), sempre com confirmação; processos do Paseo, do sistema e de outros usuários não podem ser parados. Uma execução cujo wrapper terminou mas cujos processos de teste ou build seguem rodando aparece como sobra, com um botão que os para.

**Portas e serviços**: o que escuta neste Mac ou em um nó, agrupado por para quem trabalha e com quem pode acessar cada porta. Portas de contêiner mostram o nome do contêiner, e uma porta que o runner-pool encaminha por ssh entre este Mac e um nó aparece marcada dos dois lados. O menu de uma porta abre ou copia `localhost:<porta>` ou para o processo.

**Docker**: contêineres por projeto do compose com estado, portas, CPU, memória e tempo ativo; logs, iniciar, parar, reiniciar e remover; uso de disco com o que pode ser recuperado, remoção de contêineres parados ou imagens sem tag e imagens por tamanho. Volumes nunca são tocados e nada roda `prune -a`. Quando o motor está parado neste Mac, um botão abre o Docker, o OrbStack ou o Rancher Desktop.

## O que lê e o que envia

O lado do daemon roda `runner-pool --status --json` e lê o log de execuções do runner-pool em `~/.cache/runner-pool/runs.jsonl`, a cada cinco segundos com a tela aberta e a cada 15 segundos só para a linha da barra lateral. Ele amostra este Mac e cada nó a cada cinco segundos enquanto os gráficos são vistos e a cada 30 segundos fora disso, cada nó pela própria conexão ssh mantida aberta, então um nó lento não atrasa os outros. O histórico dos gráficos fica na memória do daemon e começa vazio após reiniciar.

Ele só executa runner-pool, `ps`, `lsof`, `ss` e `docker`, e não envia nada para lugar nenhum. Só envia sinais a uma execução que você cancela ou para, ou a um processo ou contêiner em que você age. Só se conecta aos hosts do arquivo de nós.
