# Reazioni: Brindisi

> Aggiornato il 2026-12-19: l'impronta è stata tolta (non piaceva, inutile) e l'animazione dei calici rifatta.

## Perché

Il like è scontato. Le reazioni devono essere a tema laurea, con un gesto solo, minimal e tranquille,
e lasciare un ricordo collettivo invece di un numero.

## 1. Brindisi (al posto del like)

- **Doppio tap sulla foto aperta** → due flûte di cristallo con champagne si scontrano vicino al punto
  toccato (spostate quanto basta per restare sulla foto); la foto si scurisce un po' attorno.
- Disegnate su canvas (`toastPaint.ts`); il moto è una funzione pura del tempo (`toastMotion.ts`, con test):
  - 0–460 ms arrivano accelerando, senza frenare prima dell'urto;
  - 460 ms i bordi si toccano esattamente: 45 ms di fermo immagine, lampo, alone che si allarga, vibrazione;
  - poi rimbalzo smorzato, champagne che ondeggia, gocce, pulviscolo d'oro, bollicine più vivaci;
  - 1,6–2,3 s i calici si allontanano e sfumano.
- Un nuovo doppio tap fa sfumare il brindisi in corso e ne avvia un altro.
- Con "riduci movimento" attivo: i due calici fermi, in dissolvenza.
- **Niente suono.**
- **Vibrazione:** `navigator.vibrate([14, 36, 8])` dove esiste (Android). Su iPhone nessuna vibrazione
  (Safari non la supporta; scartato il trucco dell'interruttore nascosto). L'animazione resta identica.
- A destra della foto, in basso: icona calici e sotto il numero, nient'altro. L'icona ha la sagoma delle flûte
  dell'animazione: vuote e grigie; piene di champagne se hai brindato. La foto lascia libera una striscia di 58 px
  (`focusRect.ts`, con test): sul telefono si stringe e si sposta un po' a sinistra, su schermo largo resta al centro.
  Toccando il numero si apre la lista di chi ha brindato; toccando l'icona metti o togli il tuo brindisi.
- Badge discreto con l'icona dei calici e il numero su pila (home) e miniatura (album), solo da 3 brindisi in su.
  Sui video sta in alto, perché in basso c'è il simbolo play.
- Guida iniziale: un passo solo, "Brindisi", dopo "Gli altri". Mostra l'animazione vera su una foto d'esempio,
  il numero che passa da 2 a 3 e il badge che compare sulla miniatura della home.
- Regole: un brindisi per persona per foto (i doppi tap successivi rifanno l'animazione, non il numero);
  vale anche sulle proprie foto; i contenuti "Solo per Kekko" non ricevono brindisi dagli altri.

## Backend

- Le reazioni stanno nelle Script Properties, una chiave per foto: `r:<fileId>` →
  `{ b: [nomi] }`. Nessun foglio Google: niente permessi nuovi da autorizzare.
- Azione `react { code, name, id, tipo }`, dove `tipo` è `brindisi` o `-brindisi`.
  Controlla che la foto stia in una cartella invitati e che non sia privata (oppure che sia tua),
  poi legge, modifica e riscrive la chiave sotto `LockService`. Risponde con lo stato aggiornato.
- Feed e album allegano `reactions: { fileId: … }` letto al momento, fuori dalla cache del feed;
  l'impronta delle reazioni entra nella `version` del feed, così il polling vede i cambi.
- Sul telefono il gesto ha effetto subito; le richieste vanno in una coda che riprova gli errori di rete
  e annulla quelli rifiutati dal server. Il polling ogni 10 s porta le reazioni degli altri.
- Deploy con clasp sul deployment esistente. Le versioni vecchie dell'app ignorano `reactions`.

## Fuori scope

Foto del giorno (rimandata), suono, interruttore aptico per iOS, notifiche, commenti, classifiche.
