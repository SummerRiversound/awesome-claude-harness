# Runner Pool

Zeigt, wie sich die Claude-Code-Sitzungen auf diesem Rechner über das Plugin runner-pool dessen CPU teilen.

## So funktioniert es

Die Daemon-Seite misst diesen Mac und jeden Node alle fünf Sekunden, solange die Diagramme der Ansicht gelesen werden, und alle 30 Sekunden, sobald sie eine Minute lang niemand gelesen hat. Jeder Node wird über seine eigene, dauerhaft offene ssh-Verbindung gelesen (etwa 50 ms pro Lesevorgang), unabhängig von den anderen, sodass ein langsamer oder nicht erreichbarer Node keinen der anderen aufhält.

Die Daemon-Seite führt `runner-pool --status --json` aus und liest das Laufprotokoll, das runner-pool in `~/.cache/runner-pool/runs.jsonl` führt: alle fünf Sekunden, solange die Ansicht geöffnet ist, und alle 15 Sekunden allein für die Zeile in der Seitenleiste; Lesevorgänge innerhalb von drei Sekunden teilen sich einen Lauf.

## Einrichtung

Braucht das Claude-Code-Plugin runner-pool aus awesome-claude-harness auf dem Daemon-Rechner (macOS oder Linux).

Nodes sind die anderen Computer, an die runner-pool große Checks schickt, beliebig viele: Ein Desktop und zwei Laptops können alle angehängt sein. Sie stehen in `~/.config/runner-pool/nodes` (`RUNNER_POOL_NODES` verweist auf einen anderen Ort), je einer pro Zeile als `<ssh host> [slots=N] [workers=N]`; `runner-pool --add-node <ssh host>` fügt einen hinzu. Das Plugin liest diese Datei bei jeder Messung neu, sodass ein hinzugefügter oder entfernter Node ohne Neustart erscheint.

## Was es zeigt

In der Sprache der App: English, 한국어, 日本語, 简体中文, 繁體中文, Español, Português (Brasil), Deutsch oder Français. Fahre über einen Balken oder Slot (auf Touch-Geräten: tippe darauf), um Projekt, Befehl, Wartezeit, Laufzeit und Ergebnis zu sehen.

- Ein Satz oben, der sagt, was gerade zählt, etwa Läufe, die warten, während Node-Slots frei sind, oder welcher Node nicht antwortet.
- Vier Zahlen: laufend, wartend, die typische Wartezeit und der Anteil der Läufe auf den Nodes in der letzten Stunde.
- Das Panel dieses Macs: CPU, Speicher, Swap und Festplatte jetzt (tippe auf eines für Balken pro Kern, die Speicheraufteilung, Swap oder das Volume), die Check-Slots, gefüllt mit den Läufen, die sie belegen, sowie CPU und Speicher über 3 Minuten, 15 Minuten oder eine Stunde. Zeigt man auf ein Diagramm, wandert ein Fadenkreuz durch alle und nennt die Werte dieses Zeitpunkts.
- Eine kompakte Karte pro Node nach seinem ssh-Host, bis zu vier nebeneinander (eine auf dem Telefon): sein Zustand, CPU und Speicher jetzt, seine Check-Slots (fahre über einen Slot für den Lauf, Rechtsklick oder gedrückt halten zum Abbrechen oder Stoppen) und die CPU über den gewählten Zeitraum; ein Node, der nicht antwortet, sagt das. Drücke eine Karte, um das vollständige Panel dieses Nodes wie beim Mac unter ihrer Zeile zu öffnen; drücke sie erneut zum Schließen. Ein einzelner Node öffnet sich von selbst.
- Die Warteschlange der Reihe nach, die Wartezeit jedes Laufs als Balken und wann er starten dürfte: eine Spanne, geschätzt daraus, wie lange die Läufe vor ihm üblicherweise dauern (derselbe Befehl in diesem Projekt, sonst dieselbe Art dort, sonst dieselbe Art irgendwo), und daraus, welche Tokens und Node-Slots zuerst frei werden, wobei die Slots aller antwortenden Nodes als ein Pool zählen. Ein laufender Slot zeigt seine Restzeit auf dieselbe Weise; fahre darüber, um zu sehen, worauf die Schätzung beruht. Ein dünner Streifen am unteren Rand eines laufenden Slots zeigt den Fortschritt: durchgezogen, wenn die Ausgabe es hergibt (der Prozentwert von pytest oder bei vitest die fertigen Testdateien im Verhältnis zu den Dateien, die der Lauf umfasst, gelesen aus der Datei, in die der Befehl seine Ausgabe schreibt), blass, wenn es nur die bisherige Zeit im Verhältnis zur üblichen Zeit ist. Bei einem vitest-Lauf fügt runner-pool neben den eigenen Reportern des Laufs einen eigenen stillen Reporter hinzu, der fertige Testdateien zählt, egal welchen Reporter die Sitzung sieht; ein Lauf, dessen Reporter es nicht erkennen kann (seine Konfiguration setzt sie, oder er startet über pnpm oder yarn), zeigt den zeitbasierten Streifen.
- Die letzten fünfzehn Minuten pro Rechner: eine gepunktete Linie für die Wartezeit jedes Laufs, dann ein Balken für den Lauf selbst, rot umrandet, wenn er fehlgeschlagen ist.
- Rechtsklick oder gedrückt halten auf einem wartenden Lauf in der Warteschlange (oder auf seiner Schaltfläche ⋯) bricht ihn ab, auf einem laufenden Slot stoppt es ihn; beides fragt zweimal nach. Das Plugin prüft in diesem Moment noch einmal, dass der Prozess noch dieser Lauf ist, dir gehört und ein runner-pool-Wrapper ist, bevor es etwas sendet.

Der Tab Läufe liest das ganze Laufprotokoll (bis zu einer Woche) alle 30 Sekunden, solange er geöffnet ist:

- Filter nach Rechner (dieser Mac oder ein Node), Art, Ergebnis und Projekt sowie eine Suche über Befehl, Projekt und Notiz; jedes Diagramm und jede Liste folgt ihnen.
- Läufe pro Zeitabschnitt, nach Rechner aufgeteilt (dieser Mac in Grau, jeder Node in seiner eigenen Farbe in der Reihenfolge der Node-Datei), die Wartezeit p50 und p90 sowie Fehlschläge, mit einem gemeinsamen Fadenkreuz über die drei Diagramme.
- Laufzeit und Wartezeit pro Art und pro Projekt (sortierbar) und die längsten Wartezeiten.
- Jeder Lauf in einer sortierbaren Tabelle; drücke einen für seinen vollständig protokollierten Befehl, Ordner, Notiz und Zeiten und kopiere den Befehl.

Der Verlauf der letzten zehn Minuten wird vom Daemon aus den Messungen aufgebaut und beginnt daher nach einem Neustart leer.

Der Tab Prozesse zeigt die Prozesse dieses Macs oder eines Nodes (gewählt über seinen ssh-Host), alle fünf Sekunden gelesen, solange der Tab geöffnet ist:

- Wer die CPU und den Speicher nutzt, als zwei Balken, aufgeteilt nach Paseo-Agent (die `PASEO_AGENT_ID` in der Umgebung eines Prozesses oder seines Elternprozesses; nur diese ID wird gelesen), runner-pool-Lauf (seine Art und sein Projekt sowie der Agent, der ihn gestartet hat), Paseo, das Betriebssystem und den Rest. Fahre über einen Teil für seine größten Prozesse; drücke darauf, um die Tabelle zu filtern.
- Die Prozesse: sortierbare Spalten, Suche nach Name, Befehl oder PID, Filter-Chips, 50 Zeilen auf einmal.
- Das Menü eines Prozesses (drücken, Rechtsklick oder lang drücken): was er ist (sein Besitzer, ob er gerade startet, einen Lastsprung hat, die ganze Zeit ausgelastet ist oder Speicher hält und ob er den Baum seines Agents verlassen hat), Stoppen mit TERM und erzwungenes Stoppen mit KILL, sobald TERM ignoriert wurde. Jedes fragt nach Bestätigung; Paseo selbst, das System und die Prozesse anderer Benutzer lassen sich nicht stoppen. Der Daemon prüft in diesem Moment noch einmal, dass die PID noch derselbe Prozess ist.
- Ein Lauf, dessen runner-pool-Wrapper beendet ist, dessen Test- oder Build-Prozesse aber noch laufen, erscheint als übrig, mit einer Schaltfläche, die sie stoppt.

Der Tab Ports & Dienste zeigt, was auf diesem Mac oder einem Node lauscht, alle fünf Sekunden gelesen, solange der Tab geöffnet ist:

- Laufende Apps: jeder Listener nach dem gruppiert, für den er arbeitet (Agent, runner-pool-Lauf, Container, Paseo, das System), seine Ports als Chips, gefärbt danach, wer sie erreichen kann (jede Schnittstelle, eine Schnittstelle oder nur dieser Rechner).
- Jeder Port in einer sortierbaren Tabelle mit Suche und Bereichsfilter; IPv4- und IPv6-Bindungen eines Prozesses sind eine Zeile. Der veröffentlichte Port eines Containers nennt den Container; ein Port, den runner-pool per ssh zwischen diesem Mac und einem Node weiterleitet, ist auf beiden Seiten markiert.
- Das Menü eines Ports: `localhost:<port>` öffnen oder kopieren, was der Prozess ist, und ihn stoppen, mit derselben Bestätigung und denselben Prüfungen wie im Tab Prozesse.

Der Tab Docker zeigt die Container, den Speicherverbrauch und die Images dieses Macs oder eines Nodes, alle zehn Sekunden, solange er geöffnet ist:

- Container nach Compose-Projekt gruppiert (Testcontainers und von Hand gestartete getrennt), mit Zustand, Image, veröffentlichten Ports (drücke einen, um ihn unter Ports zu sehen), CPU, Speicher und Laufzeit.
- Das Menü eines Containers: Logs (letzte 200 Zeilen, kopieren, aktualisieren), starten, stoppen, neu starten, einen gestoppten entfernen; der Daemon prüft in diesem Moment, dass die ID noch den Container bezeichnet, den du gesehen hast.
- Speicherverbrauch pro Art mit dem, was sich freiräumen lässt, Entfernen gestoppter Container oder Images ohne Tag und die Images nach Größe, mit markierten Images ohne Tag. Volumes werden nie angefasst, und nichts führt `prune -a` aus.
- Ist die Engine auf diesem Mac aus, öffnet eine Schaltfläche Docker, OrbStack oder Rancher Desktop, was davon installiert ist. `docker` wird im PATH und an den üblichen Installationsorten gesucht.

Es liest lokale Dateien und führt nur runner-pool, `ps`, `lsof`, `ss` und `docker` aus; es sendet nichts irgendwohin und signalisiert nur einen Lauf, den du abbrichst oder stoppst, oder einen Prozess, den du stoppst. Eine Messung auf einem Node öffnet eine ssh-Verbindung zu ihm, die auch die Stopp-Signale trägt, die du bestätigst; es verbindet sich nur mit Hosts aus der Node-Datei.
