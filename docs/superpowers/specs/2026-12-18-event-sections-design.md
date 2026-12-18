# Proclamazione e Festa: due giornate separate in home e negli album

## Perché

La proclamazione (17/12) è fatta, tutte le foto caricate finora sono di quel giorno. Il 21/12 c'è la festa.
Kekko vuole che le due giornate restino separate, senza tab: chi apre il sito vede prima la giornata
in corso e, sotto un divisore, quella precedente.

## Cosa vede l'invitato

Prima del 21/12 (Europe/Rome): tutto come oggi, nessun divisore.

Dal 21/12 in poi (anche nei giorni dopo):

```
          Laurea Kekko
             Festa            ← sottotitolo del giorno, resta com'è (solo il 21)
 ───────────── Festa ─────────────
   pile di chi ha postato qualcosa della festa
   — oppure, se nessuno: mezza pagina "Ancora nessun post per la festa /
     Tocca la fotocamera e carica il primo!"
 ────────── Proclamazione ──────────
   pile di chi NON ha nulla della festa
```

- Ogni invitato compare una volta sola: in Festa se ha almeno un contenuto condiviso della festa,
  altrimenti in Proclamazione. Appena posta qualcosa della festa, la sua pila sale.
- La pila mostra solo i contenuti della sua sezione (le 3 carte + il "+N" contano solo quelli).
- La tua pila resta prima nella sua sezione. Mentre carichi, le carte locali stanno nella sezione
  del giorno della foto che stai inviando.
- Album (di chiunque, anche il tuo con i contenuti nascosti): dal 21/12 stesso divisore —
  Festa in alto, poi Proclamazione. Si mostra solo il divisore delle giornate che hanno contenuti.
  Prima del 21/12 l'album resta senza divisori.

## Regola: a che giornata appartiene un contenuto

Giorno del contenuto (`day`, `YYYY-MM-DD`):

1. foto: data di scatto letta dal telefono **prima** della compressione (EXIF DateTimeOriginal,
   poi DateTime). L'app ricodifica le foto sopra 1,5 MB e così la data EXIF si perde: va letta
   dall'originale al momento della scelta e mandata al backend all'apertura dell'upload.
2. se l'EXIF manca: `File.lastModified` (Android: spesso la data di scatto o di ricezione su WhatsApp),
3. backend, se l'app non l'ha mandata: `imageMediaMetadata.time` di Drive (foto non compresse),
4. altrimenti la data di caricamento (`createdTime`), giorno di Roma.

Il giorno non può essere dopo il giorno di caricamento (orologio della fotocamera sbagliato):
si prende il minore dei due. Testi e note vocali: data di caricamento.

Giornata: `day >= 2026-12-21` → Festa, altrimenti Proclamazione. Le foto già caricate non hanno
data di scatto salvata: cadono su `createdTime`, tutte prima del 21 → Proclamazione (corretto).

## Approcci considerati

- **Backend manda il giorno di ogni contenuto, l'app raggruppa (scelto).** Il backend conosce le date
  (Drive), l'app conosce già il calendario degli eventi (`eventSubtitle.ts`): un solo posto per
  le date degli eventi, la home riorganizza le pile senza nuove richieste.
- Backend che raggruppa già per evento: date degli eventi duplicate nel backend, ogni ritocco
  richiede un deploy clasp, e l'album del proprietario passa da un'altra strada.
- Solo client: impossibile, oggi l'app non riceve nessuna data per contenuto.
- Data di caricamento invece che di scatto: scartata da Kekko, le foto caricate in ritardo
  finirebbero nella giornata sbagliata.

## Come (decisioni prese)

- Backend (`apps-script/src`): `uploadMeta` salva `appProperties.takenDay` se valido; `toItem` aggiunge
  `day` secondo la regola sopra; le query Drive chiedono anche `imageMediaMetadata(time)`.
  Test in `apps-script/test/lib.test.js`. Deploy con clasp sulla deployment esistente.
- Client: lettura giorno di scatto alla scelta della foto (prima di `detach`/compressione) salvata
  in `extra.takenDay`, che arriva già a `startUpload`. Calendario eventi + raggruppamento in moduli
  puri con test; Home e Album disegnano le sezioni con un divisore comune.
- Risposte in cache senza `day`: trattate come Proclamazione.

## Lasciato a chi costruisce

Stile esatto del divisore e della mezza pagina vuota (in linea con Home.css), nomi dei moduli.

## Fuori scope

Spostare a mano un contenuto da una giornata all'altra; cartelle Drive separate per giornata.
