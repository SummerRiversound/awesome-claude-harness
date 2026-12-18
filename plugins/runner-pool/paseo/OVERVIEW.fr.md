# Runner Pool

Montre comment les sessions Claude Code de cette machine se partagent son CPU grâce au plugin runner-pool.

## Fonctionnement

Le côté démon échantillonne ce Mac et chaque nœud toutes les cinq secondes tant que les graphiques de l’écran sont lus, puis toutes les 30 secondes quand personne ne les a lus depuis une minute. Chaque nœud est lu séparément, par sa propre connexion ssh maintenue ouverte (environ 50 ms par lecture) : un nœud lent ou injoignable ne retarde donc aucun autre.

Le côté démon exécute `runner-pool --status --json` et lit le journal des exécutions que runner-pool tient dans `~/.cache/runner-pool/runs.jsonl`, toutes les cinq secondes tant que l’écran est ouvert et toutes les 15 secondes pour la seule ligne de la barre latérale ; les lectures faites à moins de trois secondes d’intervalle partagent une même exécution.

## Configuration

Nécessite le plugin Claude Code runner-pool d’awesome-claude-harness sur la machine du démon (macOS ou Linux).

Les nœuds sont les autres ordinateurs auxquels runner-pool envoie les grosses vérifications, en nombre quelconque : un poste fixe et deux portables peuvent tous être rattachés. Ils sont listés dans `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` pointe ailleurs), un par ligne sous la forme `<hôte ssh> [slots=N] [workers=N]` ; `runner-pool --add-node <hôte ssh>` en ajoute un. Le plugin relit ce fichier à chaque échantillon : un nœud ajouté ou retiré apparaît donc sans redémarrage.

## Ce qu’il affiche

Dans la langue de l’app : English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch ou Français. Survolez une barre ou une place (appuyez, sur un écran tactile) pour voir son projet, sa commande, son attente, sa durée d’exécution et son résultat.

- Une phrase en haut dit ce qui compte maintenant, par exemple des exécutions en attente alors que des places de nœud restent libres, ou quel nœud ne répond pas.
- Quatre chiffres : en cours, en attente, l’attente habituelle et la part des exécutions passées sur les nœuds durant la dernière heure.
- Le panneau de ce Mac : CPU, mémoire, swap et disque à l’instant (appuyez sur l’un pour voir les barres par cœur, le détail de la mémoire, le swap ou le volume), les places de vérification remplies par les exécutions qui les occupent, et le CPU et la mémoire sur 3 minutes, 15 minutes ou une heure. Pointer un graphique déplace un réticule sur tous les autres, avec les valeurs à cet instant.
- Une carte compacte par nœud, nommée d’après son hôte ssh, quatre au plus par rangée (une sur téléphone) : son état, son CPU et sa mémoire à l’instant, ses places de vérification (survolez une place pour voir l’exécution ; clic droit ou appui long pour l’annuler ou l’arrêter) et son CPU sur la période choisie ; un nœud qui ne répond pas l’indique. Appuyez sur une carte pour ouvrir le panneau complet de ce nœud, comme celui de ce Mac, sous sa rangée ; appuyez de nouveau pour le fermer. Un nœud unique s’ouvre de lui-même.
- La file d’attente dans l’ordre, l’attente de chaque exécution sous forme de barre, et le moment où elle devrait démarrer : une plage probable calculée d’après la durée habituelle des exécutions qui la précèdent (la même commande dans ce projet, sinon le même type dans ce projet, sinon le même type n’importe où) et d’après les jetons et les places de nœud qui se libèrent en premier, les places de tous les nœuds qui répondent étant comptées comme un seul pool. Une place en cours d’exécution affiche de la même façon le temps restant ; survolez-la pour voir sur quoi repose l’estimation. Un mince bandeau au bas d’une place en cours montre où elle en est : plein quand sa sortie le dit (le pourcentage de pytest, ou les fichiers de test terminés de vitest rapportés aux fichiers que l’exécution couvre, lus dans le fichier où la commande écrit sa sortie), pâle quand il s’agit seulement du temps écoulé rapporté à la durée habituelle. Pour une exécution vitest, runner-pool ajoute son propre reporter silencieux à côté de ceux de l’exécution, qui compte les fichiers de test terminés quel que soit le reporter que voit la session ; une exécution dont il ne peut pas connaître les reporters (sa configuration les définit, ou elle démarre via pnpm ou yarn) affiche le bandeau fondé sur le temps.
- Les quinze dernières minutes par machine : une ligne en pointillés pour l’attente de chaque exécution, puis une barre pour son exécution, bordée de rouge en cas d’échec.
- Clic droit ou appui long sur une exécution en attente dans la file (ou sur son bouton ⋯) pour l’annuler, ou sur une place en cours pour l’arrêter ; les deux demandent deux confirmations. Au moment voulu, le plugin vérifie de nouveau que le processus est toujours cette exécution, qu’il est à vous et qu’il s’agit d’un wrapper runner-pool avant d’envoyer quoi que ce soit.

L’onglet Exécutions lit tout le journal des exécutions (jusqu’à une semaine) toutes les 30 secondes tant qu’il est ouvert :

- Des filtres par machine (ce Mac ou n’importe quel nœud), type, résultat et projet, et une recherche sur la commande, le projet et la note ; tous les graphiques et listes les suivent.
- Les exécutions par tranche de temps réparties par machine (ce Mac en gris, chaque nœud dans sa propre couleur, dans l’ordre du fichier des nœuds), l’attente p50 et p90, et les échecs, avec un seul réticule sur les trois graphiques.
- La durée d’exécution et l’attente par type et par projet (triables), et les attentes les plus longues.
- Chaque exécution dans un tableau triable ; appuyez sur l’une pour voir sa commande complète telle qu’elle est journalisée, son dossier, sa note et ses durées, et copier la commande.

L’historique de dix minutes est conservé par le démon à partir des lectures, il est donc vide après un redémarrage.

L’onglet Processus montre les processus de ce Mac ou d’un nœud (choisi par son hôte ssh), lus toutes les cinq secondes tant que l’onglet est ouvert :

- Qui utilise le CPU et la mémoire, sous forme de deux barres réparties par agent Paseo (le `PASEO_AGENT_ID` de l’environnement d’un processus ou de celui de son parent ; seul cet identifiant est lu), exécution runner-pool (son type et son projet, et l’agent qui l’a lancée), Paseo, le système d’exploitation et le reste. Survolez une part pour voir ses principaux processus ; appuyez dessus pour filtrer le tableau.
- Les processus : colonnes triables, recherche par nom, commande ou PID, puces de filtre, 50 lignes à la fois.
- Le menu d’un processus (appui, clic droit ou appui long) : ce que c’est (son propriétaire, s’il démarre, s’il a un pic d’activité, s’il est occupé depuis toujours ou s’il retient de la mémoire, et s’il a quitté l’arbre de son agent), l’arrêt avec TERM, et l’arrêt forcé avec KILL une fois que TERM a été ignoré. Chaque action demande confirmation ; Paseo lui-même, le système et les processus des autres utilisateurs ne peuvent pas être arrêtés. Le démon vérifie de nouveau, à ce moment-là, que le PID est toujours le même processus.
- Une exécution dont le wrapper runner-pool s’est terminé mais dont les processus de test ou de build tournent encore apparaît comme un reste, avec un bouton qui les arrête.

L’onglet Ports et services montre ce qui écoute sur ce Mac ou sur un nœud, lu toutes les cinq secondes tant que l’onglet est ouvert :

- Les apps en cours : chaque processus à l’écoute regroupé selon pour qui il travaille (agent, exécution runner-pool, conteneur, Paseo, système), ses ports sous forme de puces colorées selon qui peut les atteindre (toutes les interfaces, une seule interface, ou cette machine seulement).
- Chaque port dans un tableau triable avec recherche et filtre de portée ; les liaisons IPv4 et IPv6 d’un même processus forment une seule ligne. Le port publié d’un conteneur nomme le conteneur ; un port que runner-pool redirige par ssh entre ce Mac et un nœud est marqué des deux côtés.
- Le menu d’un port : ouvrir ou copier `localhost:<port>`, ce qu’est le processus, et l’arrêter, avec les mêmes confirmations et vérifications que l’onglet Processus.

L’onglet Docker montre les conteneurs, l’espace disque et les images de ce Mac ou d’un nœud, toutes les dix secondes tant qu’il est ouvert :

- Les conteneurs regroupés par projet compose (Testcontainers et ceux lancés à la main à part), avec leur état, leur image, leurs ports publiés (appuyez sur l’un pour le voir dans Ports), leur CPU, leur mémoire et leur durée de fonctionnement.
- Le menu d’un conteneur : journaux (200 dernières lignes, copie, actualisation), démarrer, arrêter, redémarrer, supprimer un conteneur arrêté ; le démon vérifie à ce moment-là que l’id désigne toujours le conteneur que vous avez vu.
- L’espace disque par type avec ce qui est récupérable, la suppression des conteneurs arrêtés ou des images sans tag, et les images triées par taille avec les images sans tag signalées. Les volumes ne sont jamais touchés et rien n’exécute `prune -a`.
- Quand le moteur est arrêté sur ce Mac, un bouton ouvre Docker, OrbStack ou Rancher Desktop, selon ce qui est installé. `docker` est cherché dans le PATH et aux emplacements d’installation usuels.

Il lit des fichiers locaux et exécute seulement runner-pool, `ps`, `lsof`, `ss` et `docker` ; il n’envoie rien nulle part, et n’envoie un signal que pour une exécution que vous annulez ou arrêtez, ou un processus que vous arrêtez. Vérifier un nœud ouvre une seule connexion ssh vers lui, qui transporte aussi les signaux d’arrêt que vous confirmez ; il ne se connecte qu’aux hôtes du fichier des nœuds.
