// Sitenin gerçek bota bağlanan yarısı: Discord girişi ve müzik motoru. Discord'un kendisi taklit edilir.
process.env.DISCORD_TOKEN ||= 'test';
process.env.VOICE_BAGLANTI_BEKLEME_MS = '50';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PermissionsBitField } = require('discord.js');
const musicManager = require('../src/music/musicManager');
const { createAuth } = require('../src/web/auth');
const { createBotPlayer } = require('../src/web/botPlayer');
const { createWebServer } = require('../src/web/server');

const uyeler = new Map([['1', { id: '1', username: 'pyo' }]]);
let simdi = Date.now();
const auth = createAuth({ secret: 'gizli', baseUrl: 'https://bot.ornek.com', findMember: (id) => uyeler.get(id), now: () => simdi });

async function siteAc(t, player) {
  const server = createWebServer({ player, auth, getUser: auth.getUser, site: { overview: (u) => ({ ad: u.username }) }, search: { getTrack: () => ({ videoId: 'c', title: 'C', duration: 5 }) } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return (yol, { cookie = '', ...o } = {}) =>
    fetch(`http://127.0.0.1:${server.address().port}${yol}`, { redirect: 'manual', ...o, headers: { cookie, 'Content-Type': 'application/json' } });
}
const cerez = (res, ad) => res.headers.getSetCookie().find((c) => c.startsWith(`${ad}=`));

const yolu = (link) => link.slice('https://bot.ornek.com'.length);
const gir = (al, id = '1') => al(yolu(auth.createLink(id)));

test('giriş: bağlantısı olmayan yalnız giriş ekranını görür, bağlantıyla gelen siteyi görür', async (t) => {
  const al = await siteAc(t, { getState: () => ({}), onChange() {} });
  assert.match(await (await al('/')).text(), /Discord'da <strong>!site<\/strong> yaz/);
  for (const yol of ['/api/site', '/api/events', '/api/search?q=a']) assert.equal((await al(yol)).status, 401, yol);
  assert.equal((await al('/api/control', { method: 'POST', body: '{"action":"skip"}' })).status, 401);

  const donus = await gir(al);
  assert.equal(donus.headers.get('location'), '/');
  assert.match(cerez(donus, 'oturum'), /HttpOnly; SameSite=Lax; Secure/);
  const cookie = cerez(donus, 'oturum').split(';')[0];
  assert.deepEqual(await (await al('/api/site', { cookie })).json(), { ad: 'pyo' });
  assert.match(await (await al('/', { cookie })).text(), /id="scene-toggle"/);

  // Başkasının kimliğine çevrilmiş, süresi uzatılmış ya da bozuk çerez geçmez.
  const [, sure, imza] = cookie.split('=')[1].split('.');
  uyeler.set('2', { id: '2', username: 'furkan' });
  for (const sahte of [`2.${sure}.${imza}`, `1.${Number(sure) + 1}.${imza}`, `1.${sure}.`, 'x', '']) {
    assert.equal((await al('/api/site', { cookie: `oturum=${sahte}` })).status, 401, sahte);
  }
  const ayrilan = uyeler.get('1');
  uyeler.delete('1');
  assert.equal((await al('/api/site', { cookie })).status, 401); // sunucudan ayrıldı
  uyeler.set('1', ayrilan);
  simdi += 8 * 24 * 3600 * 1000;
  assert.equal((await al('/api/site', { cookie })).status, 401); // bir hafta geçti
  assert.match(cerez(await al('/cikis'), 'oturum'), /Max-Age=0/);
});

test('giriş: bağlantı tek kullanımlık, kısa süreli ve yalnız üyelere verilir', async (t) => {
  const al = await siteAc(t, { getState: () => ({}), onChange() {} });
  const reddedildi = async (yol, cookie) => {
    const res = await al(yol, { cookie });
    assert.equal(res.headers.get('location'), '/?eski', yol);
    assert.equal(cerez(res, 'oturum'), undefined);
  };
  const ilk = yolu(auth.createLink('1'));
  const cookie = cerez(await al(ilk), 'oturum').split(';')[0];
  await reddedildi(ilk);
  assert.equal((await al(ilk, { cookie })).headers.get('location'), '/'); // zaten girmiş olan ekranda kalmaz
  assert.match(await (await al('/?eski')).text(), /süresi dolmuş/);

  const eski = yolu(auth.createLink('1'));
  const yeni = yolu(auth.createLink('1'));
  await reddedildi(eski); // yenisi alınınca eskisi geçersiz
  simdi += 5 * 60 * 1000 + 1;
  await reddedildi(yeni);
  for (const yol of ['/giris', '/giris?bilet=', '/giris?bilet=uydurma']) await reddedildi(yol);
  assert.equal(auth.createLink('99'), null);
});

// Discord sunucusunun taklidi: ses kanalları, üyelerin bulunduğu kanal, gönderilen mesajlar.
function sunucuKur() {
  const mesajlar = [];
  const guild = { id: 'g', name: 'Deneme', voiceAdapterCreator: () => ({ sendPayload: () => true, destroy() {} }) };
  const kanal = (id, izin = PermissionsBitField.All) => ({
    id, name: id, guild, userLimit: 0, members: new Map(), permissionsFor: () => new PermissionsBitField(izin),
    send: async (m) => { mesajlar.push(m); return { delete: async () => {}, edit: async () => {} }; },
  });
  const [genel, oyun, kapali] = [kanal('genel'), kanal('oyun'), kanal('kapali', 0n)];
  const uye = (channel) => ({ voice: { channel } });
  guild.members = { me: uye(null), cache: new Map([['1', uye(genel)], ['2', uye(oyun)], ['3', uye(null)], ['4', uye(kapali)]]) };
  return { guild, mesajlar };
}
const sarki = (videoId) => ({ videoId, title: videoId.toUpperCase(), duration: 100 });

test('bot oynatıcısı: siteden eklenen şarkı botun sırasına girer, kurallar Discord ile aynı', async (t) => {
  const { guild, mesajlar } = sunucuKur();
  const p = createBotPlayer(guild);
  let degisim = 0;
  p.onChange(() => degisim++);
  t.after(() => musicManager.stop('g'));
  const [pyo, furkan, disarida, izinsiz] = ['1', '2', '3', '4'].map((id) => ({ id, username: `u${id}` }));

  assert.equal(p.getState().title, null);
  for (const ad of ['togglePause', 'shuffle', 'cycleLoop', 'seek']) assert.equal(p[ad](1), false, ad);
  assert.equal(p.skip(undefined, pyo), false);
  assert.match(p.denied(disarida, true), /sesli kanala gir/);
  assert.match(p.denied(izinsiz, true), /iznim yok/);
  assert.equal(p.denied(pyo, true), null);

  assert.equal(p.add(sarki('aaaaaaaaaaa'), pyo), true);
  assert.equal(p.add(sarki('bbbbbbbbbbb'), pyo), false);
  assert.ok(degisim >= 2);
  const { queue, ...durum } = p.getState();
  assert.deepEqual(durum, { videoId: 'aaaaaaaaaaa', title: 'AAAAAAAAAAA', duration: 100, requestedBy: 'u1', position: 0, paused: true, preparing: true, loop: 'kapali', channel: 'genel' });
  assert.deepEqual(queue, [{ title: 'BBBBBBBBBBB', requestedBy: 'u1' }]);
  assert.match(mesajlar.at(-1), /u1.*siteden sıraya ekledi/);

  // Ses başlamadan duraklatma ve sarma olmaz; başka kanaldaki kumandaya ve sıraya dokunamaz.
  assert.equal(p.togglePause(), false);
  assert.equal(p.seek(5), false);
  assert.match(p.denied(furkan, false), /aynı ses kanalında/);
  assert.match(p.denied(furkan, true), /genel.*çalıyor/);
  assert.equal(p.denied(pyo, false), null);

  const once = degisim;
  assert.equal(p.cycleLoop(), true);
  assert.equal(p.getState().loop, 'sarki');
  musicManager.setLoop('g', 'kuyruk'); // Discord'dan yapılan değişiklik de siteye gider
  assert.ok(degisim >= once + 2);
});

test('sıradan seçme: seçilene geçilir, öncekiler atlanır, sıra değiştiyse yanlış şarkı çalmaz', (t) => {
  const { guild } = sunucuKur();
  const p = createBotPlayer(guild);
  t.after(() => musicManager.stop('g'));
  const pyo = { id: '1', username: 'u1' };
  for (const id of ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd']) p.add(sarki(id), pyo);
  const sira = () => musicManager.getState('g').queue.map((s) => s.title[0]).join('');

  assert.equal(musicManager.siradanGec('g', 0, 'zzzzzzzzzzz'), false);
  assert.equal(sira(), 'BCD');
  assert.equal(musicManager.siradanGec('g', 0, 'ccccccccccc'), true); // numara eskimiş, video kimliği doğru
  assert.equal(sira(), 'CD');
  musicManager.setLoop('g', 'kuyruk');
  assert.equal(musicManager.siradanGec('g', 1, 'ddddddddddd'), true);
  assert.equal(sira(), 'DC'); // sıra tekrarında atlanan sona gider
});

test('bot oynatıcısı: duraklatma ve sarma botun konumuna göre yapılır', (t) => {
  const { guild } = sunucuKur();
  const p = createBotPlayer(guild);
  const durum = { current: { title: 'A', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', duration: 100, seekOffsetMs: 30_000 }, queue: [], loop: 'kapali', voiceChannel: { id: 'genel', name: 'genel' }, player: { state: { status: 'playing', resource: { playbackDuration: 1500 } } } };
  t.mock.method(musicManager, 'getState', () => durum);
  const sar = t.mock.method(musicManager, 'seekBy', async () => true);
  const duraklat = t.mock.method(musicManager, 'pause', () => {});
  const surdur = t.mock.method(musicManager, 'resume', () => {});

  assert.equal(p.getState().position, 31.5);
  p.seek(50);
  assert.equal(sar.mock.calls[0].arguments[1], 18.5);
  durum.seekDurum = { hedef: 50 }; // ilk sarma sürerken gelen ikincisi
  p.seek(60);
  assert.equal(sar.mock.calls[1].arguments[1], 10);
  p.togglePause();
  durum.player.state.status = 'paused';
  assert.equal(p.getState().paused, true);
  p.togglePause();
  assert.deepEqual([duraklat.mock.callCount(), surdur.mock.callCount()], [1, 1]);
});

test('site: ayarları yazılmamış botta hiç açılmaz', async () => {
  const config = require('../src/config');
  config.webUrl = null;
  const site = require('../src/web/start');
  assert.equal(await site.start(null), null);
  assert.deepEqual([site.isOpen(), site.linkFor('1')], [false, null]);
});

test('site: yasak işlemin nedeni düz metin olarak döner, oynatıcıya ulaşmaz', async (t) => {
  let ulasan = 0;
  simdi = Date.now();
  const al = await siteAc(t, { getState: () => ({}), onChange() {}, denied: () => '**genel** dolu', skip: () => ulasan++, add: () => ulasan++ });
  const cookie = cerez(await gir(al), 'oturum').split(';')[0];
  for (const [yol, body] of [['/api/control', '{"action":"skip"}'], ['/api/play', '{"videoId":"c"}']]) {
    const res = await al(yol, { method: 'POST', body, cookie });
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { text: 'genel dolu' });
  }
  assert.equal(ulasan, 0);
});
