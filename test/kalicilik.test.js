// better-sqlite3 yerine Node'un kendi SQLite'ı (bellekte) kullanılır: gerçek migration ve repo SQL'i çalışır.
process.env.DISCORD_TOKEN ||= 'test';

const { test, beforeEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(':memory:');
const migrations = path.join(__dirname, '../src/database/migrations');
for (const dosya of fs.readdirSync(migrations).sort()) db.exec(fs.readFileSync(path.join(migrations, dosya), 'utf8'));
db.transaction = (fn) => (...args) => {
  db.exec('BEGIN');
  try {
    const sonuc = fn(...args);
    db.exec('COMMIT');
    return sonuc;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
};
const dbYolu = require.resolve('../src/database/db');
require.cache[dbYolu] = { id: dbYolu, filename: dbYolu, loaded: true, exports: db };

const economyRepo = require('../src/database/repositories/economyRepo');
const remindersRepo = require('../src/database/repositories/remindersRepo');
const blackjack = require('../src/commands/games/blackjack');
const ready = require('../src/events/ready');

mock.timers.enable({ apis: ['setInterval'] });
const islensin = () => new Promise((r) => setImmediate(() => setImmediate(r)));

// Botun açılışını taklit eder; `send` kanala giden mesajı karşılar.
function botuBaslat(send = async () => {}) {
  ready.execute({
    user: { tag: 'bot', setActivity: () => {} },
    guilds: { cache: [] },
    channels: { fetch: async () => ({ isTextBased: () => true, send }) },
  });
}
async function yoklama() {
  mock.timers.tick(30_000);
  await islensin();
}
const bekleyen = () => remindersRepo.getDueReminders().length;
const hata = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setInterval'] });
  for (const tablo of ['users', 'reminders', 'open_bets']) db.exec(`DELETE FROM ${tablo}`);
});

test('hatırlatıcı: geçici hatada silinmez, sonraki denemede bir kez gönderilir', async () => {
  remindersRepo.createReminder('u', 'k', 'çayı kapat', 1);
  const giden = [];
  let hatalar = [new Error('ağ koptu'), hata(503)];
  botuBaslat(async (m) => {
    if (hatalar.length) throw hatalar.shift();
    giden.push(m);
  });

  await yoklama();
  await yoklama();
  assert.equal(bekleyen(), 1);
  await yoklama();
  await yoklama();
  assert.deepEqual(giden, ['⏰ <@u> hatırlatma: çayı kapat']);
  assert.equal(bekleyen(), 0);
});

test('hatırlatıcı: kanal silinmişse ya da izin yoksa sonsuza kadar denenmez', async () => {
  for (const status of [403, 404]) {
    remindersRepo.createReminder('u', 'k', 'mesaj', 1);
    let deneme = 0;
    mock.timers.reset();
    mock.timers.enable({ apis: ['setInterval'] });
    botuBaslat(async () => { deneme++; throw hata(status); });
    await yoklama();
    await yoklama();
    assert.equal(deneme, 1);
    assert.equal(bekleyen(), 0);
  }
});

test('hatırlatıcı: uzun mesaj bölünerek eksiksiz gider', async () => {
  const mesaj = 'a'.repeat(3900);
  remindersRepo.createReminder('u', 'k', mesaj, 1);
  const giden = [];
  botuBaslat(async (m) => {
    if (m.length > 2000) throw hata(400);
    giden.push(m);
  });
  await yoklama();
  assert.equal(giden.join(''), `⏰ <@u> hatırlatma: ${mesaj}`);
  assert.equal(bekleyen(), 0);
});

test('hatırlatıcı: yavaş gönderim sürerken aynı kayıt ikinci kez gönderilmez', async () => {
  remindersRepo.createReminder('u', 'k', 'mesaj', 1);
  let deneme = 0;
  let bitir;
  botuBaslat(() => { deneme++; return new Promise((r) => (bitir = r)); });
  await yoklama();
  await yoklama();
  assert.equal(deneme, 1);
  bitir();
  await islensin();
  assert.equal(bekleyen(), 0);
});

// Karıştırma etkisizleşir: oyuncu K+Q (20), kasa J+10 (20) alır.
async function elAc(t, bet) {
  t.mock.method(Math, 'random', () => 0.9999999);
  const collector = new EventEmitter();
  collector.stop = () => collector.emit('end');
  await blackjack.execute({
    guildId: 'g',
    user: { id: 'u' },
    options: { getInteger: () => bet },
    reply: async () => ({ createMessageComponentCollector: () => collector }),
    editReply: async () => {},
  });
  return collector;
}
const bakiye = () => economyRepo.getBalance('g', 'u');

test('blackjack: bot el sürerken yeniden başlarsa bahis bir kez iade edilir', async (t) => {
  economyRepo.addBalance('g', 'u', 1000);
  const el = await elAc(t, 400);
  assert.equal(bakiye(), 600);

  botuBaslat();
  assert.equal(bakiye(), 1000);
  botuBaslat();
  assert.equal(bakiye(), 1000);

  // Eski süreç kapanmadan önce eli bitirmeye kalkarsa iade edilmiş bahis ikinci kez ödenmez.
  el.emit('collect', { customId: 'stand', update: async () => {} });
  assert.equal(bakiye(), 1000);
});

test('blackjack: biten ya da süresi dolan el açılışta iade edilmez', async (t) => {
  economyRepo.addBalance('g', 'u', 1000);
  (await elAc(t, 400)).emit('collect', { customId: 'stand', update: async () => {} }); // berabere
  assert.equal(bakiye(), 1000);
  (await elAc(t, 400)).emit('end'); // süre doldu, bahis kayıp
  assert.equal(bakiye(), 600);
  botuBaslat();
  assert.equal(bakiye(), 600);
});
