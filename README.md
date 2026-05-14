# Telegram Status Monitor

Monitora lo stato online di un contatto Telegram e invia notifiche via bot.

---

## Sezione 1 — Setup da zero (nuovo PC o nuovo numero di telefono)

### Prerequisiti

- **Node.js** installato (https://nodejs.org)
- Un account Telegram attivo sul numero che vuoi usare

---

### Passo 1 — Clona il repository

```powershell
git clone https://github.com/TUO_USERNAME/tg_monitor.git
cd tg_monitor
```

---

### Passo 2 — Crea i file di configurazione dai template

```powershell
Copy-Item tg-config.json.template tg-config.json
Copy-Item bot-config.json.template bot-config.json
Copy-Item .gramjs-session.template .gramjs-session
```

Poi compila i file come descritto nei passi seguenti.

---

### Passo 3 — Ottieni le credenziali API Telegram (`tg-config.json`)

Il file `tg-config.json` contiene le credenziali dell'app MTProto, necessarie per connettersi direttamente al protocollo Telegram.

1. Vai su **https://my.telegram.org/apps** e fai login con il tuo numero di telefono
2. Se non hai ancora un'app, clicca **Create new application** e compila:
   - **App title**: qualsiasi nome (es. `monitor`)
   - **Short name**: qualsiasi (es. `monitor`)
   - **Platform**: Desktop
   - **URL**: `http://localhost`
3. Nella pagina dell'app trovi:
   - **App api_id** — un numero intero (es. `32815359`)
   - **App api_hash** — clicca l'icona del lucchetto per mostrare la stringa hex di 32 caratteri

Modifica `tg-config.json`:

```json
{
  "apiId": 32815359,
  "apiHash": "fe835743f610890d0bfb097e270b6242"
}
```

> ⚠️ `apiId` è un numero intero, senza virgolette. `apiHash` è una stringa, con virgolette.

> ⚠️ Ogni numero di telefono deve avere la propria app su my.telegram.org. Non condividere queste credenziali.

---

### Passo 4 — Crea il bot per le notifiche (`bot-config.json`) — opzionale

Il bot serve per ricevere notifiche Telegram sul telefono quando il contatto cambia stato. Se non ti servono le notifiche, lascia perdere questo passo — lo script funziona comunque stampando tutto su console.

**Ottenere il token del bot:**

1. Su Telegram cerca **@BotFather** e invia `/newbot`
2. Segui le istruzioni (nome del bot, username che deve finire in `bot`)
3. BotFather risponde con il **token**, una stringa nel formato `1234567890:ABCdefGHIjklMNOpqrsTUVwxyz`

**Ottenere il proprio chat_id:**

1. Cerca su Telegram lo username del bot appena creato e invia `/start`
2. Apri nel browser: `https://api.telegram.org/bot<TOKEN>/getUpdates`  
   (sostituisci `<TOKEN>` con il token del bot)
3. Nella risposta JSON trovi `"chat": { "id": 830642354 }` — quel numero è il tuo `chatId`

Modifica `bot-config.json`:

```json
{
  "token": "1234567890:ABCdefGHIjklMNOpqrsTUVwxyz",
  "chatId": "830642354"
}
```

> ⚠️ Sia `token` che `chatId` sono stringhe, con virgolette.

---

### Passo 5 — File di sessione (`.gramjs-session`)

Il file `.gramjs-session` viene generato automaticamente al primo login e non va modificato a mano. Il template è un file vuoto — lascialo così, sarà lo script a riempirlo.

Se stai ripristinando una sessione da un backup, puoi copiare il file `.gramjs-session` originale al posto del template.

---

### Passo 6 — Installa le dipendenze

```powershell
npm install
```

---

### Passo 7 — Primo avvio e autenticazione

```powershell
node status.js "Nome Contatto"
```

Lo script chiede:

| Campo | Cosa inserire |
|-------|---------------|
| `Numero di telefono` | Il tuo numero con prefisso internazionale, es. `+393296315064` |
| `Codice OTP` | Il codice che ricevi come messaggio Telegram (non SMS) |
| `Password 2FA` | La password di autenticazione a due fattori se impostata, altrimenti INVIO |

Al termine del login vedrai:
```
[INFO] - [Signed in successfully as Simone]
Monitoraggio: Nome Contatto (id: ...)
```

La sessione viene salvata in `.gramjs-session`. Ai successivi avvii non viene più chiesto il login.

---

### Riepilogo file dopo il setup

| File | Descrizione | Nel repo |
|------|-------------|----------|
| `tg-config.json` | api_id e api_hash dell'app Telegram | ❌ (solo il .template) |
| `bot-config.json` | Token e chat_id del bot | ❌ (solo il .template) |
| `.gramjs-session` | Sessione MTProto (generata al login) | ❌ (solo il .template) |
| `tg-config.json.template` | Template con valori placeholder | ✅ |
| `bot-config.json.template` | Template con valori placeholder | ✅ |
| `.gramjs-session.template` | File vuoto di riferimento | ✅ |
| `status.js` | Script principale | ✅ |
| `package.json` | Dipendenze Node | ✅ |

---

## Sezione 2 — Uso ordinario

### Avvio

```powershell
# Per nome (ricerca automatica)
node status.js "Nome Contatto"

# Per @username (risoluzione diretta)
node status.js "@username"

# Per ID numerico (risoluzione diretta)
node status.js 8502698190
```

Se il nome corrisponde a più contatti, lo script mostra una lista e chiede di scegliere.

### Cosa fa lo script

- All'avvio mostra lo stato attuale del contatto e invia una notifica bot
- Resta in ascolto in tempo reale per i cambi di stato (non fa polling: usa gli aggiornamenti MTProto)
- Quando il contatto passa da offline a online (o viceversa) stampa il cambio e invia una notifica bot

### Output di esempio

```
Monitoraggio: Saponetta Vodafone (id: 8502698190)
[09:56:10] 🔔 monitoraggio avviato
Saponetta Vodafone: visto 11 min fa ⚫
In ascolto per cambi di stato. Ctrl+C per uscire.

[10:03:44] 🔄 cambio stato
Saponetta Vodafone: online 🟢

[10:07:21] 🔄 cambio stato
Saponetta Vodafone: visto 3 min fa ⚫
```

### Fermare il monitoraggio

```
Ctrl+C
```

### Note

- Se il contatto ha impostato la privacy su "Nessuno" per l'ultimo accesso, lo status sarà sempre `n/d` e non arriveranno aggiornamenti — è una limitazione lato Telegram, non aggirabile.
- La sessione `.gramjs-session` è legata al numero di telefono. Se cambi numero, elimina il file e rifai il setup dal Passo 2.
- Il file `tg-config.json` è legato all'account con cui è stata creata l'app su my.telegram.org. Se cambi account, devi ricreare l'app.
