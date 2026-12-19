// !help: bölümler, düğmeyle sayfa değiştirme ve Discord sınırları.
process.env.DISCORD_TOKEN ||= 'test';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { installMemoryDb } = require('../src/web/demoDb');

installMemoryDb();
const client = {};
require('../src/handlers/loadCommands')(client);
const site = require('../src/web/start');
const help = client.commands.get('help');
const interactionCreate = require('../src/events/interactionCreate');

const metin = (p) => JSON.stringify(p.components[0].toJSON());
async function yaz(konu) {
  let yanit;
  await help.execute({ client, options: { getString: () => konu }, reply: async (p) => (yanit = p) });
  return yanit;
}

test('!help: her bölüm düğmesiyle listelenir, kapalı sitenin komutu görünmez', async (t) => {
  const bolumler = (p) => p.components[0].toJSON().components.filter((k) => k.type === 9);
  const ana = await yaz(null);
  assert.deepEqual(bolumler(ana).map((b) => b.accessory.custom_id), help.KATEGORILER.map((k) => `help:${k.klasor}`));
  assert.doesNotMatch(metin(ana), /userinfo, site|site, userinfo|, site/);
  t.mock.method(site, 'isOpen', () => true);
  assert.match(metin(await yaz(null)), /, site/);
});

test('!help: her sayfa Discord sınırlarına sığar ve düğmeyle açılır', async () => {
  for (const id of ['ana', ...help.KATEGORILER.map((k) => k.klasor)]) {
    let sayfa;
    await interactionCreate.execute({ isButton: () => true, customId: `help:${id}`, client, update: async (p) => (sayfa = p) });
    const yazilar = sayfa.components[0].toJSON().components.flatMap((k) => (k.components ?? [k]).map((p) => p.content ?? ''));
    assert.ok(yazilar.join('').length < 4000, id);
  }
});

test('!help <konu>: komut, bölüm ya da hata', async () => {
  assert.match(metin(await yaz('!play')), /\*\*!play\*\* <sarki>/);
  assert.match(metin(await yaz('müzik')), /\*\*!skip\*\*/);
  assert.match((await yaz('yok')).embeds[0].data.description, /bulamadım/);
});
