# Runner Pool

Wenn mehrere Claude-Code-Sitzungen gleichzeitig Tests, Typprüfungen und Builds starten, nimmt sich jede so viele Kerne wie möglich: Der Rechner hängt, Tests laufen in Timeouts, die Sitzungen versuchen es erneut, und es wird schlimmer. Das Claude-Code-Plugin runner-pool behebt das, indem es diese Befehle in eine Warteschlange stellt, damit sie sich die Kerne teilen, und große Checks an andere Rechner schickt, die du per ssh erreichst (seine Nodes).

Dieses Plugin zeigt diese Aufteilung in Paseo: welche Läufe die Check-Slots auf diesem Mac und auf jedem Node belegen, was in der Warteschlange wartet und wann es voraussichtlich startet, und wie die Läufe der letzten Woche verliefen. Die Tabs Prozesse, Ports & Dienste und Docker sowie CPU und Speicher dieses Macs funktionieren auch ohne runner-pool.

![Die Übersicht: zwei wartende Läufe, Slots und Diagramme dieses Macs, zwei Nodes mit vollen Slots und die Warteschlange mit dem voraussichtlichen Start jedes Laufs](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/overview.png)

## Einrichtung

- Das Claude-Code-Plugin [runner-pool](https://github.com/SummerRiversound/awesome-claude-harness/tree/main/plugins/runner-pool) auf dem Rechner, auf dem der Paseo-Daemon läuft, mit Python 3. Seine eigene Einrichtung hebt das Bash-Zeitlimit von Claude Code an (`BASH_MAX_TIMEOUT_MS`), damit ein wartender Lauf warten und trotzdem fertig werden kann.
- Der Paseo-Daemon auf macOS. Nodes laufen unter Linux.
- Es reiht ein, was Claude-Code-Sitzungen ausführen, über einen Claude-Code-Hook. Befehle anderer Agenten wie Codex gehen nicht durch die Warteschlange, erscheinen aber im Tab Prozesse.
- Das Plugin sucht runner-pool im Plugin-Cache von Claude Code (unter `CLAUDE_CONFIG_DIR`, falls gesetzt, sonst unter `~/.claude`) oder im PATH. Anderswo installiert, setze `RUNNER_POOL_BIN` auf seinen Pfad. Findet es runner-pool nicht, sagt die Übersicht, wie du es bekommst und wo gesucht wurde.
- Nodes stehen in `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` zeigt woandershin), einer pro Zeile als `<ssh-Host> [slots=N] [workers=N]`; `runner-pool --add-node <ssh-Host>` fügt einen hinzu. Das Plugin liest diese Datei bei jeder Messung neu, ein hinzugefügter oder entfernter Node erscheint also ohne Neustart.

## Was es zeigt

Alles in der Sprache der App: English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch oder Français. Fahre über einen Balken oder Slot (oder tippe darauf) für Projekt, Befehl, Wartezeit, Laufzeit und Ergebnis.

**Übersicht**

- Ein Satz oben sagt, was gerade zählt, etwa wartende Läufe bei freien Node-Slots oder welcher Node nicht antwortet, dazu die typische Wartezeit und der Anteil der Läufe auf Nodes in der letzten Stunde.
- Dieser Mac: CPU, Speicher, Swap und Festplatte jetzt (eins antippen für Balken pro Kern, die Aufteilung des Speichers, Swap oder das Volume), die von Läufen belegten Check-Slots sowie CPU und Speicher über 3 Minuten, 15 Minuten oder eine Stunde.
- Eine Karte pro Node: Zustand, CPU und Speicher, Slots und CPU über den gewählten Zeitraum. Ein Klick auf die Karte öffnet das volle Panel dieses Nodes.
- Die Warteschlange der Reihe nach, wie lange jeder Lauf schon wartet und wann er voraussichtlich startet: ein Bereich aus der üblichen Dauer der Läufe davor und den Slots, die zuerst frei werden. Ein laufender Slot zeigt seine Restzeit genauso, und ein dünner Streifen zeigt den Fortschritt (aus dem Prozentwert von pytest oder den fertigen Testdateien von vitest, wenn die Ausgabe es verrät, sonst aus der üblichen Dauer).
- Die letzten fünfzehn Minuten pro Rechner: eine gepunktete Linie für die Wartezeit jedes Laufs, dann ein Balken für den Lauf, rot umrandet, wenn er fehlschlug.
- Rechtsklick oder langes Drücken auf einen wartenden Lauf bricht ihn ab, auf einen laufenden Slot stoppt ihn. Beides fragt zweimal nach, und das Plugin prüft vor dem Senden erneut, dass der Prozess noch dieser Lauf ist, dir gehört und ein runner-pool-Wrapper ist.

**Läufe**: das ganze Lauf-Log (bis zu einer Woche) mit Filtern nach Rechner, Art, Ergebnis und Projekt und einer Suche über Befehl, Projekt und Notiz. Läufe pro Zeitabschnitt nach Rechner, Wartezeit p50 und p90, Fehlschläge, Laufzeit und Wartezeit pro Art und pro Projekt, die längsten Wartezeiten und jeder Lauf in einer sortierbaren Tabelle mit vollem Befehl.

![Der Tab Läufe: Läufe pro halbe Stunde nach Rechner, Wartezeiten und Fehlschläge, dann nach Art, nach Projekt und die längsten Wartezeiten](https://raw.githubusercontent.com/SummerRiversound/awesome-claude-harness/runner-pool-paseo-v0.13.0/plugins/runner-pool/paseo/assets/runs.png)

**Prozesse**: wer CPU und Speicher dieses Macs oder eines Nodes nutzt, aufgeteilt nach Paseo-Agent (die `PASEO_AGENT_ID` in der Umgebung eines Prozesses oder seines Elternprozesses; nur diese ID wird gelesen), runner-pool-Lauf, Paseo, dem System und dem Rest. Das Menü eines Prozesses erklärt, was er ist, und kann ihn stoppen (TERM, dann KILL, wenn TERM ignoriert wurde), jeweils mit Bestätigung; Prozesse von Paseo, vom System und von anderen Benutzern lassen sich nicht stoppen. Ein Lauf, dessen Wrapper beendet ist, dessen Test- oder Build-Prozesse aber weiterlaufen, erscheint als Überbleibsel, mit einem Knopf, der sie stoppt.

**Ports & Dienste**: was auf diesem Mac oder einem Node lauscht, gruppiert danach, für wen es arbeitet, und wer jeden Port erreichen kann. Container-Ports nennen den Container, und ein Port, den runner-pool per ssh zwischen diesem Mac und einem Node weiterleitet, ist auf beiden Seiten markiert. Das Menü eines Ports öffnet oder kopiert `localhost:<Port>` oder stoppt den Prozess.

**Docker**: Container nach Compose-Projekt mit Zustand, Ports, CPU, Speicher und Laufzeit; Logs, Starten, Stoppen, Neustarten und Entfernen; Speicherbelegung mit dem, was sich freigeben lässt, Entfernen gestoppter Container oder unbenannter Images und Images nach Größe. Volumes werden nie angefasst, und nichts führt `prune -a` aus. Ist die Engine auf diesem Mac aus, öffnet ein Knopf Docker, OrbStack oder Rancher Desktop.

## Was es liest und sendet

Die Daemon-Seite führt `runner-pool --status --json` aus und liest das Lauf-Log von runner-pool in `~/.cache/runner-pool/runs.jsonl`, alle fünf Sekunden bei offenem Bildschirm und alle 15 Sekunden nur für die Zeile in der Seitenleiste. Sie misst diesen Mac und jeden Node alle fünf Sekunden, solange die Diagramme angesehen werden, sonst alle 30 Sekunden, jeden Node über seine eigene offen gehaltene ssh-Verbindung, sodass ein langsamer Node keinen anderen bremst. Der Verlauf der Diagramme liegt im Speicher des Daemons und beginnt nach einem Neustart leer.

Es führt nur runner-pool, `ps`, `lsof`, `ss` und `docker` aus und sendet nichts irgendwohin. Signale gehen nur an einen Lauf, den du abbrichst oder stoppst, oder an einen Prozess oder Container, auf den du einwirkst. Es verbindet sich nur mit Hosts aus der Node-Datei.
