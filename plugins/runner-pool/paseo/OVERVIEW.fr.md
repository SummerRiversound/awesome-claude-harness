# Runner Pool

Quand plusieurs sessions Claude Code lancent en même temps des tests, des vérifications de types et des builds, chacune prend tous les cœurs qu’elle peut : l’ordinateur se fige, les tests dépassent leur délai et les sessions recommencent, ce qui aggrave les choses. Le plugin Claude Code runner-pool règle cela en mettant ces commandes en file d’attente pour qu’elles se partagent les cœurs, et en envoyant les grosses vérifications à d’autres ordinateurs joignables en ssh (ses nœuds).

Ce plugin montre ce partage dans Paseo : quelles exécutions occupent les places de vérification sur ce Mac et sur chaque nœud, ce qui attend dans la file et quand cela devrait démarrer, et comment se sont passées les exécutions de la dernière semaine. Les onglets Processus, Ports et services et Docker, ainsi que le CPU et la mémoire de ce Mac, fonctionnent aussi sans runner-pool.

![La vue d’ensemble : deux exécutions en attente, les places et graphiques de ce Mac, deux nœuds aux places pleines et la file avec le démarrage prévu de chaque exécution](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/overview.png)

## Configuration

- Le plugin Claude Code [runner-pool](https://github.com/SummerRiversound/awesome-claude-harness/tree/main/plugins/runner-pool) sur la machine qui exécute le démon Paseo, avec Python 3. Sa propre configuration relève la limite de temps Bash de Claude Code (`BASH_MAX_TIMEOUT_MS`) pour qu’une exécution en file puisse attendre et quand même aller au bout.
- Le démon Paseo sur macOS. Les nœuds tournent sous Linux.
- Il met en file ce que lancent les sessions Claude Code, via un hook Claude Code. Les commandes d’autres agents, comme Codex, ne passent pas par la file, mais apparaissent dans l’onglet Processus.
- Le plugin cherche runner-pool dans le cache de plugins de Claude Code (sous `CLAUDE_CONFIG_DIR` s’il est défini, sinon sous `~/.claude`) ou dans le PATH. Installé ailleurs, définissez `RUNNER_POOL_BIN` sur son chemin. S’il ne le trouve pas, la vue d’ensemble explique comment l’obtenir et où il a cherché.
- Les nœuds sont listés dans `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` pointe ailleurs), un par ligne sous la forme `<hôte ssh> [slots=N] [workers=N]` ; `runner-pool --add-node <hôte ssh>` en ajoute un. Le plugin relit ce fichier à chaque mesure, donc un nœud ajouté ou retiré apparaît sans redémarrage.

## Ce qu’il affiche

Tout est dans la langue de l’app : English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch ou Français. Survolez une barre ou une place (ou touchez-la) pour voir son projet, sa commande, son attente, sa durée et son résultat.

**Vue d’ensemble**

- Une phrase en haut dit ce qui compte maintenant, par exemple des exécutions qui attendent alors que des places de nœud sont libres, ou quel nœud ne répond pas, avec l’attente typique et la part des exécutions sur les nœuds sur la dernière heure.
- Ce Mac : CPU, mémoire, swap et disque maintenant (appuyez sur l’un pour les barres par cœur, la répartition de la mémoire, le swap ou le volume), les places occupées par les exécutions qui les tiennent, et le CPU et la mémoire sur 3 minutes, 15 minutes ou une heure.
- Une carte par nœud : son état, son CPU et sa mémoire, ses places et son CPU sur la période choisie. Appuyez sur une carte pour ouvrir le panneau complet de ce nœud.
- La file dans l’ordre, depuis combien de temps chaque exécution attend et quand elle devrait démarrer : un intervalle tiré de la durée habituelle des exécutions devant elle et des places qui se libèrent en premier. Une place en cours affiche son temps restant de la même façon, et une fine bande montre son avancement (le pourcentage de pytest ou les fichiers de test terminés de vitest quand la sortie le dit, sinon sa durée habituelle).
- Les quinze dernières minutes par machine : une ligne pointillée pour l’attente de chaque exécution, puis une barre pour son exécution, bordée de rouge en cas d’échec.
- Clic droit ou appui long sur une exécution en attente pour l’annuler, ou sur une place en cours pour l’arrêter. Les deux demandent deux confirmations, et le plugin revérifie avant tout envoi que le processus est toujours cette exécution, qu’il vous appartient et que c’est un wrapper runner-pool.

**Exécutions** : tout le journal (jusqu’à une semaine), avec des filtres par machine, type, résultat et projet et une recherche dans la commande, le projet et la note. Les exécutions par tranche de temps et par machine, l’attente p50 et p90, les échecs, la durée et l’attente par type et par projet, les plus longues attentes, et chaque exécution dans un tableau triable avec sa commande complète.

![L’onglet Exécutions : exécutions par demi-heure et par machine, attentes et échecs, puis par type, par projet et les plus longues attentes](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/runs.png)

**Processus** : qui utilise le CPU et la mémoire de ce Mac ou d’un nœud, réparti par agent Paseo (le `PASEO_AGENT_ID` de l’environnement du processus ou de son parent ; seul cet identifiant est lu), exécution runner-pool, Paseo, le système et le reste. Le menu d’un processus dit ce qu’il est et peut l’arrêter (TERM, puis KILL si TERM a été ignoré), avec confirmation à chaque fois ; les processus de Paseo, du système et des autres utilisateurs ne peuvent pas être arrêtés. Une exécution dont le wrapper s’est terminé mais dont les processus de test ou de build tournent encore apparaît comme restes, avec un bouton qui les arrête.

**Ports et services** : ce qui écoute sur ce Mac ou sur un nœud, groupé selon pour qui cela travaille, avec qui peut joindre chaque port. Les ports d’un conteneur nomment le conteneur, et un port que runner-pool transfère en ssh entre ce Mac et un nœud est marqué des deux côtés. Le menu d’un port ouvre ou copie `localhost:<port>` ou arrête le processus.

**Docker** : les conteneurs par projet compose avec état, ports, CPU, mémoire et durée de fonctionnement ; journaux, démarrage, arrêt, redémarrage et suppression ; l’usage disque avec ce qui est récupérable, la suppression des conteneurs arrêtés ou des images sans étiquette, et les images par taille. Les volumes ne sont jamais touchés et rien ne lance `prune -a`. Si le moteur est arrêté sur ce Mac, un bouton ouvre Docker, OrbStack ou Rancher Desktop.

## Ce qu’il lit et envoie

Côté démon, il exécute `runner-pool --status --json` et lit le journal d’exécutions de runner-pool dans `~/.cache/runner-pool/runs.jsonl`, toutes les cinq secondes quand l’écran est ouvert et toutes les 15 secondes pour la seule ligne de la barre latérale. Il mesure ce Mac et chaque nœud toutes les cinq secondes tant qu’on regarde les graphiques, sinon toutes les 30 secondes, chaque nœud par sa propre connexion ssh gardée ouverte, si bien qu’un nœud lent ne ralentit pas les autres. L’historique des graphiques vit dans la mémoire du démon et repart à vide après un redémarrage.

Il n’exécute que runner-pool, `ps`, `lsof`, `ss` et `docker`, et n’envoie rien nulle part. Il n’envoie de signal qu’à une exécution que vous annulez ou arrêtez, ou à un processus ou conteneur sur lequel vous agissez. Il ne se connecte qu’aux hôtes du fichier de nœuds.
