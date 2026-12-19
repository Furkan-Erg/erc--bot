// Veritabanı (better-sqlite3) gerekmez: repolar yerine bellekteki sahte sürümler kullanılır.
process.env.DISCORD_TOKEN ||= 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PermissionsBitField } = require('discord.js');

let hatirlatici = null;
let uyarilar = [];
function sahteRepo(ad, exports) {
  const yol = require.resolve(`../src/database/repositories/${ad}`);
  require.cache[yol] = { id: yol, filename: yol, loaded: true, exports };
}
sahteRepo('remindersRepo', { createReminder: (_u, _k, mesaj, zaman) => (hatirlatici = { mesaj, zaman }) });
sahteRepo('warningsRepo', { getWarnings: () => uyarilar });

const remind = require('../src/commands/moderation/remind');
const warnings = require('../src/commands/moderation/warnings');
const userinfo = require('../src/commands/utility/userinfo');
const { parseOptions, buildOptions } = require('../src/utils/commandOptionsAdapter');

const ID = '1234567890123456789';
const uye = { id: ID, tag: 'uye', createdTimestamp: 1, displayAvatarURL: () => 'https://example.com/a.png' };

// Komutu çalıştırır ve gönderilen embed'i düz nesne olarak döndürür (sınır aşılırsa discord.js hata fırlatır).
async function calistir(komut, values, ek = {}) {
  let yanit;
  await komut.execute({ user: uye, options: buildOptions(values), reply: async (p) => (yanit = p), ...ek });
  return yanit.embeds[0].toJSON();
}

async function hatirlat(metin) {
  hatirlatici = null;
  const simdi = Date.now();
  await calistir(remind, parseOptions(metin, remind.data.toJSON().options, {}));
  return hatirlatici && { saniye: Math.round((hatirlatici.zaman - simdi) / 1000), mesaj: hatirlatici.mesaj };
}

test('remind: Türkçe ve kısa süre birimleri doğru okunur', async () => {
  for (const [sure, saniye] of [
    ['10dk', 600], ['10dakika', 600], ['10m', 600], ['10min', 600],
    ['30sn', 30], ['30saniye', 30], ['30s', 30],
    ['2saat', 7200], ['2sa', 7200], ['2h', 7200],
    ['2gün', 172800], ['2gun', 172800], ['2g', 172800], ['2d', 172800],
    ['1h30m', 5400], ['1saat30dk', 5400], ['10DK', 600], ['"1 saat 30 dk"', 5400],
  ]) {
    assert.deepEqual(await hatirlat(`${sure} çayı kapat`), { saniye, mesaj: 'çayı kapat' }, sure);
  }
});

test('remind: anlaşılmayan süre tahmin edilmez, reddedilir', async () => {
  for (const sure of ['10', '0dk', 'yarın', '10ay', '10dkx', '5x10m', '-5dk', '1.5saat']) {
    assert.equal(await hatirlat(`${sure} mesaj`), null, sure);
  }
});

test('warnings: uzun sebepler embed sınırını aşmaz, kısa sebep aynen kalır', async () => {
  const mod = { memberPermissions: new PermissionsBitField(PermissionsBitField.All), member: { permissions: new PermissionsBitField(PermissionsBitField.All) } };
  const uyari = (reason) => ({ reason, created_at: Date.now(), moderator_id: ID });

  uyarilar = Array.from({ length: 12 }, () => uyari('a'.repeat(3900)));
  const uzun = await calistir(warnings, { user: uye }, mod);
  assert.equal(uzun.description.split('\n').length, 10);
  assert.ok(uzun.description.includes('…'));

  uyarilar = [uyari('spam yaptı')];
  assert.match((await calistir(warnings, { user: uye }, mod)).description, /^\*\*1\.\*\* spam yaptı — /);
});

test('userinfo: çok sayıda rol alan sınırını aşmaz', async () => {
  const bilgi = async (adet) => {
    const roller = Array.from({ length: adet }, () => `<@&${ID}0>`); // 20 haneli kimlik: en uzun durum
    const guild = { members: { fetch: async () => ({ joinedTimestamp: 1, roles: { cache: roller } }) } };
    return (await calistir(userinfo, {}, { guild })).fields.find((f) => f.name === 'Roller').value;
  };
  assert.match(await bilgi(250), /…ve \*\*210\*\* rol daha$/);
  assert.equal((await bilgi(40)).split(' ').length, 40);
  assert.equal(await bilgi(2), `<@&${ID}0> <@&${ID}0>`);
  assert.equal(await bilgi(0), 'Yok');
});
