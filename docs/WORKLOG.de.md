# Arbeitslog (KI-Agenten)

Alle Arbeit in diesem Repo wurde von KI-Coding-Agenten gemacht (Claude Code, Modell Opus 5.5), beauftragt von einer
Claude-Code-Hauptsitzung. Ein Mensch hat die Aufgabe gestellt, aber keinen Code geschrieben.

## 10.12.2026

- Devpost-Seiten (Regeln, Startseite, Galerie 2025) lieferten beim Abruf HTTP 403. Ein Abruf mit eigenem Browser-Kennzeichen
  wurde vom Sicherheitsfilter abgelehnt; nicht umgangen. Regeln stattdessen aus dem Auftrag der Hauptsitzung (selbst gelesen)
  und der Atlassian-Community-Ankündigung übernommen. Offen: Hauptsitzung liest Kategorien und Gewichte noch einmal gegen.
- Forge-Doku zu `rovo:mcp`, `action`, `rovo:agent`, `rovo:skill`, Teamwork Graph und Demo-Sites gelesen.
- Wichtigste Fundstücke: Rovo fehlt meist auf kostenlosen Entwickler-Sites → Demo-Site nötig; externer MCP-Zugang hat einen
  bekannten Fehler bei Apps, die an Jira und Confluence hängen → reine Jira-App; Teamwork Graph nur über „curated queries“.
- 5 Ideen bewertet, „Context Preflight“ gewählt. Gegen bestehende Marketplace-Apps (Requirement Drift Guard,
  Spec Watch, Linked Docs Review) abgegrenzt.
- Bau: reine Kernmodule (`src/core`) ohne Forge-Importe, damit alles mit Node testbar ist; Jira-Zugriff über einen
  eingespritzten HTTP-Client (`src/jira/loader.js`), Forge-Teile nur in `src/forge/platform.js`.
- Entscheidung „Basis aus dem Verlauf“: kein Einrichten nötig; Basis = letzter Wechsel von To Do nach gestartet,
  bei nicht gestarteten Vorgängen die letzte Sprint-Änderung, sonst die letzte Prüfung („Mark reviewed“).
- Entscheidung Sicherheit: alle Jira-Aufrufe `asUser()`. Die Doku empfiehlt für externe MCP-Programme `asApp()` als
  Umweg; abgelehnt, weil dann Nutzer fremde Vorgänge sehen könnten. Schlüssel aus Agenten-Eingaben werden geprüft.
- Entscheidung: nur GET-Aktionen (Community: Nicht-GET-Aktionen unzuverlässig), „Mark reviewed“ nur in der Oberfläche;
  STOP-Befunde lassen sich nicht wegquittieren.
- Entscheidung: kein Confluence (bekannter Fehler beim externen MCP für Apps an Jira + Confluence), kein `rovo:skill`.
- Projekt-Scan auf 15 Vorgänge begrenzt, Eltern-Abrufe zwischengespeichert (Zeitgrenze ca. 20–25 s).
- Abhängigkeiten auf Versionen festgelegt, die mindestens ca. 2,5 Wochen alt sind.
- `forge lint` läuft ohne registrierte App nicht („Your app could not be found“). Ersatz: offizieller Validator
  `@forge/manifest` 13.9.1 offline → fand 2 zu lange Aktions-Beschreibungen (> 255 Zeichen), behoben.
- 31 Unit-Tests grün, UI-Bündel-Prüfung grün. Keine Anmeldung, kein Deploy, nichts hochgeladen.

## 10./11.12.2026 – Test auf echter Jira-Seite (Hauptsitzung)
Seite: one-atlas-mvgo.atlassian.net (Forge-Demo-Seite, 25 Projekte, PLAT mit ueber 33.000 Vorgaengen), Umgebung development, Stand 2.3.0.
Gelaufen und gesehen:
- Anzeige am Vorgang (PLAT-33510, Testdaten nach testanleitung.md): STOP mit 4 Funden -> Blocker erledigt, Re-check: CHECK -> Mark reviewed: GO, "1 reviewed finding(s) hidden" -> neue Beschreibung, Re-check: CHECK nur mit der neuen Aenderung. Genau wie in der Anleitung.
- Projektseite (Reiter "More" -> Context Preflight): Tabelle, 15 Vorgaenge, laufende Arbeit zuerst.
- Rovo-Agent "Preflight Navigator" im Rovo-Chat: alle drei Aktionen antworten richtig (Vorgang, Projekt, meine Arbeit; letztere ohne zugewiesene Vorgaenge: "keine gefunden").
Drei Fehler nur auf echten Daten gefunden und behoben (je mit Test, 32/32 gruen):
1. Vorgaenge, die direkt in einem Sprint angelegt wurden, haben keinen Sprint-Eintrag im Verlauf -> kein Vergleichszeitpunkt. Jetzt: Sprint-Start bzw. Erstellzeit.
2. Jira schreibt einen neuen Eltern-Vorgang doppelt in den Verlauf (Epic Link + IssueParentAssociation) -> doppelte Meldung. Jetzt einmal; 5 Minuten Einrichtzeit nach dem Anlegen zaehlen nicht als Aenderung.
3. Projektseite zeigte auf grossen Projekten nur unberuehrte Vorgaenge. Jetzt laufende Arbeit zuerst; doppelte Ueberschrift entfernt.
Noch NICHT gelaufen: MCP-Werkzeuge in Rovo Studio, externer MCP-Client, Production-Deploy, Installationslink, Video.
Hinweis fuer die Anleitung: Die Projektseite steht bei vielen Reitern unter "More", nicht in der Seitenleiste.

## 11.12.2026 – Freigabe-Version, Rovo Studio, Teamwork Graph (Hauptsitzung)
- Production-Deploy (jetzt 2.2.0) auf der Demo-Seite installiert und geprueft; Installationslink erzeugt und geoeffnet (zeigt App, Rechte, Anbieter).
- Rovo Studio: neuer Agent kann die drei Werkzeuge der App hinzufuegen und im Test aufrufen.
- Teamwork Graph: Im Protokoll stand "Field 'title' in type 'JiraWorkItem' is undefined" -> die Abfrage fiel still auf die Jira-Suche zurueck. Jetzt wird nur noch `id` angefragt; Protokoll danach: "Teamwork Graph lookup ok: 1 assigned work item(s)".
- Datenschutz: Es wird keine Konto-ID mehr gespeichert (nur Zeitpunkt und technische Fingerabdruecke); oeffentlicher Datenschutz-Text (PRIVACY.md).
- Regelseite des Hackathons selbst gelesen: Kategorie-Namen und Bonus-Preise in der Einreichung angepasst.
- Weiter NICHT gelaufen: externer MCP-Client.
