# CLAUDE.md — Istruzioni per modifiche al progetto

## Descrizione generale

Script Node.js che monitora lo stato online di un contatto Telegram usando il protocollo MTProto direttamente, senza browser automation. Usa la libreria **GramJS** (`telegram` su npm, versione 2.26+).

Il flusso principale:
1. Connessione MTProto con `TelegramClient`
2. Login interattivo (solo al primo avvio, poi sessione salvata)
3. Ricerca del contatto per nome / @username / ID numerico
4. Lettura dello status iniziale dall'oggetto `User`
5. Ascolto in tempo reale degli aggiornamenti `UpdateUserStatus`
6. Notifica su console + Bot API ad ogni cambio

---

## File del progetto

| File | Ruolo | Nel repo |
|------|-------|----------|
| `status.js` | Script principale, unico file da modificare | ✅ |
| `tg-config.json` | `apiId` (intero) e `apiHash` (stringa hex 32 char) — da my.telegram.org/apps | ❌ gitignored |
| `bot-config.json` | `token` e `chatId` del bot Telegram per le notifiche — opzionale | ❌ gitignored |
| `.gramjs-session` | Stringa di sessione MTProto — generata automaticamente al login | ❌ gitignored |
| `tg-config.json.template` | Placeholder per apiId/apiHash | ✅ |
| `bot-config.json.template` | Placeholder per token/chatId | ✅ |
| `.gramjs-session.template` | File vuoto di riferimento | ✅ |
| `.gitignore` | Esclude i 3 file sensibili dal repo | ✅ |

I file sensibili non vengono mai committati. Chi clona il repo deve creare i file reali copiando i template e compilandoli — vedi README.

---

## Struttura di status.js

### Import e configurazione

```js
const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { Api } = require('telegram');
const { Raw } = require('telegram/events');  // NON da 'telegram' — vedi caveat
```

`tgConfig` e `botConfig` vengono caricati all'avvio. Se `tg-config.json` manca o è incompleto lo script esce subito. `botConfig` è opzionale: se assente le notifiche vanno solo su console.

### `formatStatus(status)`

Converte un oggetto `UserStatus` MTProto in stringa leggibile. Tipi possibili:

| className | Significato | Output |
|-----------|-------------|--------|
| `UserStatusOnline` | Contatto online ora | `"online"` |
| `UserStatusOffline` | Offline, con timestamp `wasOnline` | `"visto X min fa"` / `"visto Xh fa"` / `"visto Xg fa"` |
| `UserStatusRecently` | Offline ma visto di recente (privacy parziale) | `"visto di recente"` |
| `UserStatusLastWeek` | Visto nell'ultima settimana (privacy alta) | `"visto nell'ultima settimana"` |
| `UserStatusLastMonth` | Visto nell'ultimo mese (privacy alta) | `"visto nell'ultimo mese"` |
| `null` / altro | Privacy totale o sconosciuto | `"n/d"` |

`UserStatusOffline.wasOnline` è un timestamp Unix in secondi. Se assente (raro), ritorna `"offline"`.

### `sendViaBotApi(text)`

Invia un messaggio HTTP GET a `api.telegram.org`. Non usa il browser né GramJS — è una chiamata HTTP pura con il modulo `https` di Node. Questo è intenzionale: evita di navigare nel browser e non interferisce con la connessione MTProto del client principale.

### `findContact(client, query)`

Strategia di ricerca a tre livelli:

1. **`@username` o ID numerico** → `client.getEntity()` diretto, nessuna ricerca
2. **Nome stringa** → `contacts.Search` (API MTProto) — trova contatti in rubrica e utenti globali
3. **Fallback** → `client.getDialogs({ limit: 300 })` — cerca tra i dialoghi aperti filtrando per nome. Serve per contatti non in rubrica ma con cui si è già chattato.

Il limite di 300 dialoghi nel fallback potrebbe non bastare per account con molte chat. Se serve aumentare, modificare il valore `limit`.

### Loop principale e event handler

```js
client.addEventHandler(async (update) => {
  if (update.userId?.toString() !== contactId) return;
  ...
}, new Raw({ types: [Api.UpdateUserStatus] }));
```

`Raw` con `types` filtra gli aggiornamenti MTProto a livello di tipo, quindi il callback riceve direttamente oggetti `UpdateUserStatus` già deserializzati. `update.userId` è un BigInt in GramJS 2.x — la comparazione va fatta con `.toString()` su entrambi i lati.

Il processo rimane vivo con `await new Promise(() => {})` (Promise che non risolve mai). Il cleanup avviene sul segnale `SIGINT` (Ctrl+C).

Il flag `sending` evita notifiche sovrapposte se un cambio status arriva mentre la notifica precedente è ancora in invio.

---

## Caveat importanti

### 1. Import di `Raw` da `telegram/events`

`events` NON è esportato dal modulo principale `telegram` in GramJS 2.x. L'import corretto è:

```js
const { Raw } = require('telegram/events');  // ✅
const { events } = require('telegram');       // ❌ undefined in 2.x
```

Se aggiungi altri tipi di event handler, importarli sempre da `telegram/events`.

### 2. BigInt per gli ID utente

In GramJS 2.x, `contact.id` e `update.userId` sono `BigInt`. Non usare `===` diretto tra BigInt e string/number. Usare sempre `.toString()` per confronti:

```js
const contactId = contact.id.toString();       // salva come stringa
update.userId?.toString() !== contactId        // confronto stringa-stringa
```

### 3. Privacy del contatto

Se il contatto ha impostato la privacy dell'ultimo accesso su "Nessuno":
- Lo status iniziale sarà `null` → `"n/d"`
- Non arriveranno mai aggiornamenti `UpdateUserStatus` per quel contatto
- Lo script resta in ascolto ma non notificherà mai nulla

Non c'è modo di aggirare questa limitazione — è lato server Telegram.

### 4. Sessione e account

`.gramjs-session` contiene la stringa di sessione MTProto cifrata. È legata all'account Telegram (numero di telefono) con cui è stato fatto il primo login. Se si cambia numero o si fa logout da Telegram, il file va eliminato e il login va ripetuto.

L'`apiId` e `apiHash` in `tg-config.json` sono legati all'app creata su my.telegram.org, che è associata all'account proprietario. Se si usa un numero di telefono diverso da quello con cui è stata creata l'app, bisogna creare una nuova app su my.telegram.org con quel numero.

### 5. Rate limiting di contacts.Search

`contacts.Search` ha rate limiting lato Telegram. Non chiamarlo in loop. Nella ricerca per nome viene chiamato una sola volta all'avvio — va bene. Se si modificasse il codice per fare ricerche ripetute, aggiungere un debounce.

### 6. getDialogs e chat di gruppo

Il fallback con `getDialogs` recupera TUTTI i tipi di dialogo (privati, gruppi, canali). Il filtro `e?.className === 'User'` esclude gruppi e canali. Se si volesse monitorare uno stato in un gruppo, la logica va modificata.

### 7. Bot API vs MTProto

Le notifiche usano il Bot API HTTP (non MTProto) per semplicità e per non aprire una seconda connessione MTProto. Il bot deve aver ricevuto almeno un messaggio dall'utente (il `/start`) altrimenti Telegram restituisce `403: Forbidden`. Se le notifiche non arrivano, verificare che l'utente abbia mandato `/start` al bot.

---

## Setup guidato per un nuovo utente

Quando un utente clona il repo e chiede aiuto per configurarlo, seguire questa sequenza passo per passo. Non saltare passi — ogni errore è quasi sempre riconducibile a un passo mancato.

### 1. Copia i template

```powershell
Copy-Item tg-config.json.template tg-config.json
Copy-Item bot-config.json.template bot-config.json
Copy-Item .gramjs-session.template .gramjs-session
```

### 2. Ottieni apiId e apiHash (tg-config.json)

1. Vai su **https://my.telegram.org/apps** — login con numero di telefono + OTP
2. Se non esiste un'app, clicca "Create new application":
   - App title / Short name: qualsiasi (es. `monitor`)
   - Platform: Desktop — URL: `http://localhost`
3. Leggi **App api_id** (numero intero) e **App api_hash** (clicca il lucchetto per mostrarla)
4. Compila `tg-config.json`:
   ```json
   { "apiId": 32815359, "apiHash": "fe835743f610890d0bfb097e270b6242" }
   ```
   - `apiId` è un intero senza virgolette
   - `apiHash` è una stringa con virgolette, 32 caratteri hex

**Errori comuni:**
- `API_ID_INVALID` → apiHash letto male dallo schermo (cliccare il lucchetto per copiarlo correttamente)
- `API_ID_INVALID` → apiId con virgolette invece che intero

### 3. Configura il bot (bot-config.json) — opzionale

Se l'utente non vuole notifiche, lascia perdere questo passo.

1. Su Telegram: cerca **@BotFather** → `/newbot` → segui le istruzioni → copia il **token**
2. Manda `/start` al bot appena creato
3. Apri `https://api.telegram.org/bot<TOKEN>/getUpdates` nel browser
4. Copia il valore di `"id"` dentro `"chat"` — è il `chatId`
5. Compila `bot-config.json`:
   ```json
   { "token": "1234567890:ABCdef...", "chatId": "830642354" }
   ```
   - Entrambi i valori sono stringhe con virgolette

**Errori comuni:**
- Notifiche non arrivano → l'utente non ha mandato `/start` al bot (Telegram rifiuta messaggi a utenti che non hanno avviato il bot)
- `chatId` sbagliato → controllare che sia l'id della chat con se stessi, non l'id del bot

### 4. Installa dipendenze e primo avvio

```powershell
npm install
node status.js "Nome Contatto"
```

Al primo avvio chiede:
- **Numero di telefono**: con prefisso internazionale, es. `+393296315064`
- **Codice OTP**: arriva come messaggio Telegram (non SMS)
- **Password 2FA**: se non impostata, premere INVIO

Dopo il login, la sessione viene salvata in `.gramjs-session` — i successivi avvii non chiedono più nulla.

### 5. Verifica che funzioni

Output atteso:
```
[INFO] - [Signed in successfully as NomUtente]
Monitoraggio: Nome Contatto (id: XXXXXXXXX)
[HH:MM:SS] 🔔 monitoraggio avviato
Nome Contatto: visto X min fa ⚫
In ascolto per cambi di stato. Ctrl+C per uscire.
```

Se lo status è `n/d` e non cambia mai → il contatto ha la privacy dell'ultimo accesso impostata su "Nessuno". Non è un bug.

---

## Modifiche comuni

### Cambiare l'intervallo minimo tra notifiche

Aggiungere un timestamp dell'ultima notifica e ignorare gli aggiornamenti troppo ravvicinati:

```js
let lastNotifyTime = 0;
const notify = async (status, isChange) => {
  const now = Date.now();
  if (isChange && now - lastNotifyTime < 60_000) return; // min 1 min tra notifiche
  lastNotifyTime = now;
  ...
};
```

### Monitorare più contatti contemporaneamente

Raccogliere più `contactId` in un `Set` e nel handler controllare `contactIdSet.has(update.userId?.toString())`. Un solo `addEventHandler` può gestire tutti i contatti.

### Aggiungere log su file

Sostituire i `console.log` in `notify` con una funzione che scrive anche su file:

```js
const logFile = fs.createWriteStream(path.join(__dirname, 'status.log'), { flags: 'a' });
const log = (msg) => { console.log(msg); logFile.write(msg + '\n'); };
```
