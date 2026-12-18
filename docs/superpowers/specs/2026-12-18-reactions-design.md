# Reazioni: Brindisi e Impronta

## Perché

Il like è scontato. Le reazioni devono essere a tema laurea, con un gesto solo, minimal e tranquille,
e lasciare un ricordo collettivo invece di un numero.

## 1. Brindisi (al posto del like)

- **Doppio tap sulla foto aperta** → due flûte disegnate in SVG (vetro ambra chiaro, champagne,
  riflesso bianco; niente emoji) entrano da sinistra e destra ruotando e si scontrano nel punto toccato.
- Tempi (curva `cubic-bezier(0.2, 0.8, 0.2, 1)`):
  - 0–270 ms avvicinamento;
  - 270 ms "schiocco": leggero superamento e rimbalzo, anello che si allarga, 8 scintille, vibrazione;
  - poi 6 bollicine che salgono;
  - ~1,1 s i calici salgono e sfumano.
- **Niente suono.**
- **Vibrazione:** `navigator.vibrate([12, 40, 8])` dove esiste (Android). Su iPhone nessuna vibrazione
  (Safari non la supporta; scartato il trucco dell'interruttore nascosto). L'animazione resta identica.
- Sotto la foto la riga: icona calici (grigia; ambra se hai brindato) + "12 brindisi".
  Toccando il numero si apre la lista di chi ha brindato; toccando l'icona togli il tuo brindisi.
- Badge discreto con l'icona dei calici e il numero su pila (home) e miniatura (album), solo da 3 brindisi in su.
- Regole: un brindisi per persona per foto (i doppi tap successivi rifanno l'animazione, non il numero);
  vale anche sulle proprie foto; i contenuti "Solo per Kekko" non ricevono brindisi dagli altri.

## 2. Impronta

- **Pressione lunga (~500 ms) su un punto della foto** → anello ambra sottile che si riempie attorno al
  dito; se stacchi prima, si svuota e non succede niente. Al termine il tuo avatar (cerchio 28 px, bordo
  bianco) cade nel punto con un piccolo rimbalzo. Vibrazione `navigator.vibrate(10)` dove esiste. Niente suono.
- Aprendo la foto, dopo ~300 ms le impronte degli amici cadono una dopo l'altra (~40 ms l'una), poi restano ferme.
- Tocco su un'impronta → etichetta col nome; sulla tua anche "Togli" (si rimpicciolisce e sparisce).
- Interruttore in alto accanto alla X per nascondere/mostrare le impronte (dissolvenza).
- Riga sotto la foto: "12 brindisi · 5 impronte"; "5 impronte" apre la lista dei nomi.
- Regole: una per persona per foto (premere altrove la sposta, scivolando); solo foto e video;
  posizione salvata come x, y in percentuale (0–1); oltre 12 impronte le altre si raccolgono in un cerchio "+N".
- Gesti distinti: doppio tap = brindisi, pressione lunga = impronta. Sulla foto aperta si disattiva il
  menu di sistema della pressione lunga (iOS "Salva immagine"): `-webkit-touch-callout: none`.

## Backend

- Le reazioni stanno nelle Script Properties, una chiave per foto: `r:<fileId>` →
  `{ b: [nomi], i: [{ n, x, y }] }`. Nessun foglio Google: niente permessi nuovi da autorizzare.
- Nuova azione `react { code, name, id, tipo, x?, y? }`, dove `tipo` è uno tra `brindisi`, `-brindisi`, `impronta`, `-impronta`.
  Controlla che la foto stia in una cartella invitati e che non sia privata (oppure che sia tua),
  poi legge, modifica e riscrive la chiave sotto `LockService`. Risponde con lo stato aggiornato.
- Feed e album allegano `reactions: { fileId: … }` letto al momento, fuori dalla cache del feed;
  l'impronta delle reazioni entra nella `version` del feed, così il polling vede i cambi.
- Sul telefono il gesto ha effetto subito; le richieste vanno in una coda che riprova gli errori di rete
  e annulla quelli rifiutati dal server. Il polling ogni 10 s porta le reazioni degli altri.
- Deploy con clasp sul deployment esistente. Le versioni vecchie dell'app ignorano `reactions`.

## Fuori scope

Foto del giorno (rimandata), suono, interruttore aptico per iOS, notifiche, commenti, classifiche.
