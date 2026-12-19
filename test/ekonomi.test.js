// Veritabanı (better-sqlite3) gerekmez: economyRepo yerine bellekteki sahte sürümü kullanılır.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

let bakiye = 0;
const repoYolu = require.resolve('../src/database/repositories/economyRepo');
require.cache[repoYolu] = {
  id: repoYolu,
  filename: repoYolu,
  loaded: true,
  exports: {
    getBalance: () => bakiye,
    addBalance: (_g, _u, miktar) => (bakiye += miktar),
    openBet: (_g, _u, bahis) => (bakiye -= bahis),
    closeBet: (_id, odeme) => (bakiye += odeme),
  },
};

const blackjack = require('../src/commands/games/blackjack');
const slots = require('../src/commands/games/slots');
const { parseOptions, buildOptions } = require('../src/utils/commandOptionsAdapter');

const mesaj = (idler = [], repliedUser = null) => ({
  mentions: { users: new Map(idler.map((id) => [id, { id }])), repliedUser },
});
const coz = (komut, metin, m = mesaj()) => parseOptions(metin, komut.data.toJSON().options, m);

// Elin nasıl biteceği belli olsun diye deste sabitlenir. Dağıtım sondan: oyuncu 2 kart, kasa 2 kart.
async function elAc(bahis, kartlar) {
  const collector = new EventEmitter();
  collector.stop = () => collector.emit('end');
  const asil = Array.prototype.pop;
  const deste = kartlar?.map((rank) => ({ rank, suit: '♠' }));
  if (deste) Array.prototype.pop = function () { return this.length > 40 && this[0]?.suit ? deste.shift() : asil.call(this); };
  try {
    await blackjack.execute({
      guildId: 'g',
      user: { id: 'u' },
      options: buildOptions({ bet: bahis }),
      reply: async () => ({ createMessageComponentCollector: () => collector }),
      editReply: async () => {},
    });
  } finally {
    Array.prototype.pop = asil;
  }
  return collector;
}
const dur = { customId: 'stand', update: () => new Promise((r) => setImmediate(r)) };

beforeEach(() => {
  bakiye = 1000;
});

test('negatif ve sıfır bahis reddedilir', () => {
  for (const komut of [blackjack, slots]) {
    assert.throws(() => coz(komut, '-1000'), /^Error: Eksik veya geçersiz parametre/);
    assert.throws(() => coz(komut, '0'), /en az 1/);
    assert.equal(coz(komut, '50').bet, 50);
  }
});

test('blackjack: bahis baştan düşer, aynı parayla ikinci el açılamaz', async () => {
  const el = await elAc(1000, ['10', '9', '10', '8']);
  assert.equal(bakiye, 0);
  const ikinci = await elAc(1000, ['10', '9', '10', '8']);
  assert.equal(ikinci.listenerCount('collect'), 0);
  el.emit('end');
  assert.equal(bakiye, 0);
});

test('blackjack: hızlı çift tıklama eli bir kez öder', async () => {
  for (const [kartlar, beklenen] of [
    [['10', '9', '10', '8'], 2000], // kazanç
    [['10', '8', '10', '8'], 1000], // beraberlik
    [['10', '7', '10', '8'], 0], // kayıp
  ]) {
    bakiye = 1000;
    const el = await elAc(1000, kartlar);
    el.emit('collect', dur);
    el.emit('collect', dur);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(bakiye, beklenen);
  }
});

test('blackjack: mesaj gönderilemezse bahis iade edilir', async () => {
  const ctx = { guildId: 'g', user: { id: 'u' }, options: buildOptions({ bet: 100 }), reply: async () => { throw new Error('izin yok'); } };
  // Doğal 21 gelirse ödeme mesajdan önce yapılır; o durumda bakiye artmış olur.
  await assert.rejects(blackjack.execute(ctx));
  assert.ok(bakiye === 1000 || bakiye === 1150);
});

test('slots: ortalama geri ödeme %90 ile %100 arasında', () => {
  const toplam = slots.SYMBOLS.reduce((t, s) => t + s.weight, 0);
  let oran = 0;
  for (const a of slots.SYMBOLS) for (const b of slots.SYMBOLS) for (const c of slots.SYMBOLS) {
    oran += ((a.weight * b.weight * c.weight) / toplam ** 3) * slots.getMultiplier([a.emoji, b.emoji, c.emoji]);
  }
  assert.ok(oran > 0.9 && oran < 1, `oran: ${oran}`);
});

test('kullanıcı seçeneği metindeki etiketten çözülür, yanıtlanan kişiden değil', () => {
  const A = '111', B = '222';
  const gonder = { data: { toJSON: () => ({ options: [{ name: 'user', type: 6 }, { name: 'miktar', type: 4, min_value: 1 }] }) } };
  const yanit = mesaj([A, B], { id: A });
  const { user, miktar } = coz(gonder, `<@${B}> 100`, yanit);
  assert.equal(user.id, B);
  assert.equal(miktar, 100);
  assert.equal(coz(gonder, `sebep <@${B}>`, yanit).user, undefined);
  assert.equal(coz(gonder, '', yanit).user.id, A); // yalnız "!sok" gibi argümansız yanıtta

  const ship = require('../src/commands/fun/ship');
  const { kisi1, kisi2 } = coz(ship, `<@${B}><@!${A}>`, mesaj([A, B]));
  assert.deepEqual([kisi1.id, kisi2.id], [B, A]);
  assert.equal(coz(ship, `<@${B}>`, yanit).kisi2, undefined);
});
