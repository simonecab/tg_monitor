const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { Api } = require('telegram');
const { Raw } = require('telegram/events');
const readline = require('readline');
const https = require('https');
const path = require('path');
const fs = require('fs');

const SESSION_FILE = path.join(__dirname, '.gramjs-session');

function loadJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

const tgConfig = loadJson(path.join(__dirname, 'tg-config.json'));
if (!tgConfig?.apiId || !tgConfig?.apiHash) {
  console.error('Manca tg-config.json. Crea il file:\n{"apiId": TUO_ID, "apiHash": "TUO_HASH"}\nOttieni da https://my.telegram.org/apps');
  process.exit(1);
}

const botConfig = (() => {
  const c = loadJson(path.join(__dirname, 'bot-config.json'));
  return c?.token && c.token !== 'IL_TUO_TOKEN' ? c : null;
})();

function ask(rl, q) {
  return new Promise(resolve => rl.question(q, resolve));
}

function formatStatus(status) {
  if (!status) return 'n/d';
  switch (status.className) {
    case 'UserStatusOnline': return 'online';
    case 'UserStatusOffline': {
      if (status.wasOnline) {
        const s = Math.floor(Date.now() / 1000) - status.wasOnline;
        if (s < 60) return 'visto pochi secondi fa';
        if (s < 3600) return `visto ${Math.floor(s / 60)} min fa`;
        if (s < 86400) return `visto ${Math.floor(s / 3600)}h fa`;
        return `visto ${Math.floor(s / 86400)}g fa`;
      }
      return 'offline';
    }
    case 'UserStatusRecently': return 'visto di recente';
    case 'UserStatusLastWeek': return "visto nell'ultima settimana";
    case 'UserStatusLastMonth': return "visto nell'ultimo mese";
    default: return 'n/d';
  }
}

function sendViaBotApi(text) {
  if (!botConfig) return Promise.resolve();
  return new Promise((resolve) => {
    const params = new URLSearchParams({ chat_id: botConfig.chatId, text });
    const req = https.get(
      `https://api.telegram.org/bot${botConfig.token}/sendMessage?${params}`,
      (res) => { res.resume(); res.on('end', resolve); }
    );
    req.on('error', (err) => console.error('  [bot error]', err.message));
  });
}

function userName(user) {
  return [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || String(user.id);
}

async function findContact(client, query) {
  // @username o ID numerico: risoluzione diretta
  if (query.startsWith('@') || /^\d+$/.test(query)) {
    return [await client.getEntity(query.startsWith('@') ? query : parseInt(query))];
  }

  // Cerca nei contatti
  const res = await client.invoke(new Api.contacts.Search({ q: query, limit: 25 }));
  let users = res.users.filter(u => !u.bot && u.className === 'User');

  // Fallback: cerca nei dialoghi (contatti non in rubrica)
  if (users.length === 0) {
    console.log('Non trovato nei contatti, cerco nei dialoghi...');
    const dialogs = await client.getDialogs({ limit: 300 });
    const q = query.toLowerCase();
    users = dialogs
      .map(d => d.entity)
      .filter(e => e?.className === 'User' && !e.bot)
      .filter(u => userName(u).toLowerCase().includes(q));
  }

  return users;
}

async function main() {
  const sessionStr = (() => { try { return fs.readFileSync(SESSION_FILE, 'utf8').trim(); } catch { return ''; } })();
  const client = new TelegramClient(new StringSession(sessionStr), tgConfig.apiId, tgConfig.apiHash, {
    connectionRetries: 5,
  });

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  await client.start({
    phoneNumber: async () => (await ask(rl, 'Numero di telefono (+39...): ')).trim(),
    password: async () => (await ask(rl, 'Password 2FA: ')).trim(),
    phoneCode: async () => (await ask(rl, 'Codice OTP: ')).trim(),
    onError: (err) => console.error('Errore login:', err.message),
  });

  const newSession = client.session.save();
  if (newSession !== sessionStr) fs.writeFileSync(SESSION_FILE, newSession, 'utf8');

  let query = process.argv[2]?.trim();
  if (!query) query = (await ask(rl, 'Nome/@username/ID: ')).trim();
  rl.close();
  if (!query) { await client.disconnect(); return; }

  if (!botConfig) console.log('Nota: bot-config.json non configurato — notifiche solo su console.\n');

  let users;
  try {
    users = await findContact(client, query);
  } catch (e) {
    console.error('Errore ricerca:', e.message);
    await client.disconnect(); return;
  }

  if (users.length === 0) {
    console.error(`Nessun contatto trovato per "${query}". Prova con @username o ID numerico.`);
    await client.disconnect(); return;
  }

  let contact;
  if (users.length === 1) {
    contact = users[0];
  } else {
    const rl2 = readline.createInterface({ input: process.stdin, output: process.stdout });
    console.log('\nContatti trovati:');
    users.slice(0, 5).forEach((u, i) => console.log(`  ${i + 1}. ${userName(u)}`));
    const ans = (await ask(rl2, '\nScegli (o INVIO per annullare): ')).trim();
    rl2.close();
    const n = parseInt(ans);
    if (!ans || isNaN(n) || n < 1 || n > Math.min(users.length, 5)) {
      console.log('Annullato.'); await client.disconnect(); return;
    }
    contact = users[n - 1];
  }

  const name = userName(contact);
  const contactId = contact.id.toString();
  console.log(`Monitoraggio: ${name} (id: ${contactId})`);

  let lastStatus = formatStatus(contact.status);
  let sending = false;

  const notify = async (status, isChange) => {
    if (sending) return;
    sending = true;
    const icon = status === 'online' ? '🟢' : '⚫';
    const prefix = isChange ? '🔄 cambio stato' : '🔔 monitoraggio avviato';
    const msg = `${prefix}\n${name}: ${status} ${icon}`;
    console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);
    await sendViaBotApi(msg);
    sending = false;
  };

  await notify(lastStatus, false);
  console.log('In ascolto per cambi di stato. Ctrl+C per uscire.\n');

  const timer = setInterval(() => {
    const icon = lastStatus === 'online' ? '🟢' : '⚫';
    console.log(`[${new Date().toLocaleTimeString()}] ${name}: ${lastStatus} ${icon}`);
  }, 10000);

  client.addEventHandler(async (update) => {
    if (update.userId?.toString() !== contactId) return;
    const newStatus = formatStatus(update.status);
    if (newStatus !== lastStatus) {
      lastStatus = newStatus;
      await notify(newStatus, true);
    }
  }, new Raw({ types: [Api.UpdateUserStatus] }));

  process.on('SIGINT', async () => {
    clearInterval(timer);
    console.log('\nInterrotto.');
    await client.disconnect();
    process.exit(0);
  });

  // Tieni vivo il processo
  await new Promise(() => {});
}

main().catch(err => {
  console.error('\nErrore:', err.message);
  process.exit(1);
});
