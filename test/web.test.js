const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createWebServer } = require('../src/web/server');
const { createDemoPlayer, createDemoSite } = require('../src/web/demo');
const { createSearch } = require('../src/web/search');

let simdi = 0;
const parcalar = [
  { videoId: 'a', title: 'A', duration: 100, requestedBy: 'x' },
  { videoId: 'b', title: 'B', duration: 100, requestedBy: 'x' },
];
// YouTube'a gitmeyen arama: "hata" sorgusu iki uçta da çöker.
const search = createSearch({
  search: async (q) => {
    if (q === 'hata') throw new Error('cevap yok');
    return { videos: [{ videoId: 'c', title: `${q} klibi`, seconds: 200, author: { name: 'Kanal' } }] };
  },
  suggest: async (q) => {
    if (q === 'hata') throw new Error('cevap yok');
    return Array.from({ length: 12 }, (_, i) => `${q} ${i}`);
  },
});
let server;
let adres;

before(async () => {
  server = createWebServer({ player: createDemoPlayer(parcalar, () => simdi), ...createDemoSite(), search });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  adres = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const gonder = (govde, tur = 'application/json') =>
  fetch(`${adres}/api/control`, { method: 'POST', headers: { 'Content-Type': tur }, body: typeof govde === 'string' ? govde : JSON.stringify(govde) })
    .then((r) => r.status);

// Açık bir sayfayı temsil eder: `sonraki()` sunucudan gelen bir sonraki durumu verir.
async function sayfaAc() {
  const okuyucu = (await fetch(`${adres}/api/events`)).body.pipeThrough(new TextDecoderStream()).getReader();
  let tampon = '';
  return {
    async sonraki() {
      while (!tampon.includes('\n\n')) tampon += (await okuyucu.read()).value;
      const [mesaj, ...kalan] = tampon.split('\n\n');
      tampon = kalan.join('\n\n');
      return JSON.parse(mesaj.slice(mesaj.indexOf('data: ') + 6));
    },
    kapat: () => okuyucu.cancel(),
  };
}

test('site: bir sayfadaki sarma bütün açık sayfalara gider', async () => {
  const sayfalar = [await sayfaAc(), await sayfaAc()];
  for (const s of sayfalar) assert.equal((await s.sonraki()).position, 0);

  assert.equal(await gonder({ action: 'seek', value: 42 }), 204);
  for (const s of sayfalar) assert.equal((await s.sonraki()).position, 42);

  assert.equal(await gonder({ action: 'togglePause' }), 204);
  for (const s of sayfalar) assert.equal((await s.sonraki()).paused, true);

  await sayfalar[0].kapat();
  assert.equal(await gonder({ action: 'skip' }), 204); // kapanan sayfa ötekini etkilemez
  assert.equal((await sayfalar[1].sonraki()).title, 'B');
  await sayfalar[1].kapat();
});

test('site: geçersiz istekler reddedilir', async () => {
  for (const govde of ['bozuk', {}, { action: 'yok' }, { action: 'constructor' }, { action: 'seek' }, { action: 'seek', value: -1 }, { action: 'seek', value: '5' }]) {
    assert.equal(await gonder(govde), 400, JSON.stringify(govde));
  }
  assert.equal(await gonder('x'.repeat(5000)), 400);
  assert.equal(await gonder({ action: 'skip' }, 'text/plain'), 415);
});

test('site: yalnız kendi dosyalarını sunar', async () => {
  for (const yol of ['/', '/search.js', '/clip.js', '/scene.js', '/scenes/cuzdan.jpg', '/emoji/gift.png', '/commands.js', '/art.js', '/app.js', '/pages.js', '/style.css']) assert.equal((await fetch(adres + yol)).status, 200, yol);
  for (const yol of ['/server.js', '/..%2f..%2f.env', '/constructor']) assert.equal((await fetch(adres + yol)).status, 404, yol);
});

test('site: video istenen parçasıyla sunulur', async () => {
  const iste = (range) => fetch(`${adres}/scenes/cuzdan.mp4`, { headers: { Range: range } });
  const tam = Buffer.from(await (await fetch(`${adres}/scenes/cuzdan.mp4`)).arrayBuffer());
  const parca = await iste('bytes=10-19');
  assert.equal(parca.status, 206);
  assert.equal(parca.headers.get('content-range'), `bytes 10-19/${tam.length}`);
  assert.deepEqual(Buffer.from(await parca.arrayBuffer()), tam.subarray(10, 20));
  assert.equal((await (await iste(`bytes=${tam.length - 5}-`)).arrayBuffer()).byteLength, 5);
  assert.equal((await iste(`bytes=${tam.length}-`)).status, 416);
});

const komut = async (name, options) => (await fetch(`${adres}/api/command`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, options }),
}));
const calistir = async (name, options) => (await komut(name, options)).json();
const ozet = async () => (await fetch(`${adres}/api/site`)).json();

test('site: komutlar botun kendi kurallarıyla çalışır', async () => {
  const once = await ozet();
  assert.equal(once.me.name, 'pyo');
  assert.equal(once.shop.length, 5);

  assert.equal((await calistir('daily')).tone, 'success');
  assert.equal((await calistir('daily')).tone, 'warn'); // aynı gün ikinci harçlık yok
  assert.equal((await ozet()).me.balance, once.me.balance + 200);

  assert.equal((await calistir('satinal', { urun: 'nazar' })).tone, 'success');
  const sonra = await ozet();
  assert.equal(sonra.me.balance, once.me.balance - 300);
  assert.equal(sonra.shop.find((u) => u.id === 'nazar').owned, 1);

  const alici = sonra.members.find((m) => m.name === 'mert');
  const gonderim = await calistir('gonder', { user: alici.id, miktar: '100' });
  assert.match(gonderim.text, /\*\*mert\*\* kişisine \*\*100\*\* TL/);
  assert.equal((await ozet()).me.balance, sonra.me.balance - 100);
});

test('site: geçersiz ya da izin verilmeyen komut bakiyeyi değiştirmez', async () => {
  const { me, members } = await ozet();
  for (const [ad, secenek] of [
    ['gonder', { user: members[0].id, miktar: -50 }], ['gonder', { user: members[0].id, miktar: 1.5 }],
    ['gonder', { user: 'yok', miktar: 5 }], ['gonder', { user: me.id, miktar: 5 }], ['gonder', {}],
    ['gonder', { user: members[0].id, miktar: 1e9 }], ['slots', { bet: 0 }], ['satinal', { urun: 'kasa' }], ['satinal', null],
  ]) {
    assert.equal((await calistir(ad, secenek)).tone, 'error', `${ad} ${JSON.stringify(secenek)}`);
  }
  for (const ad of ['warn', 'blackjack', 'play', 'constructor', undefined]) assert.equal((await komut(ad)).status, 400, ad);
  assert.equal((await ozet()).me.balance, me.balance);
});

test('site: bütün eğlence komutları yanıt verir', async () => {
  const { members, zodiac } = await ozet();
  for (const [ad, secenek] of [
    ['fal'], ['burc', { burc: zodiac[0] }], ['atasozu'], ['sallama', { soru: 'x'.repeat(500) }],
    ['ship', { kisi1: members[0].id }], ['sok', { user: members[1].id }], ['dolmus'], ['eksi', { baslik: 'çay' }], ['slots', { bet: 10 }], ['work'],
  ]) {
    const yanit = await calistir(ad, secenek);
    assert.ok(yanit.text.length > 5, ad);
    assert.doesNotMatch(yanit.text, /<@|ters gitti/, ad);
  }
});

test('site: arama sonuçları sıralanır, seçilen şarkı sıraya girer', async () => {
  const al = async (yol) => fetch(adres + yol);
  assert.equal((await (await al('/api/suggest?q=tarkan')).json()).length, 8);
  assert.deepEqual(await (await al('/api/suggest?q=hata')).json(), []); // öneri gelmezse arama bozulmaz

  const cal = (videoId) => fetch(`${adres}/api/play`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ videoId, title: 'sahte' }),
  });
  assert.equal((await cal('c')).status, 404); // aranmamış video çalınamaz
  assert.equal((await (await al('/api/search?q=tarkan')).json())[0].author, 'Kanal');
  assert.deepEqual(await (await cal('c')).json(), { started: false });
  const sayfa = await sayfaAc();
  const eklenen = (await sayfa.sonraki()).queue.at(-1);
  await sayfa.kapat();
  assert.equal(eklenen.title, 'tarkan klibi'); // ad istekten değil aramadan gelir
  assert.equal(eklenen.requestedBy, 'pyo');

  assert.equal((await al('/api/search?q=hata')).status, 502);
  for (const q of ['', '%20', 'x'.repeat(101)]) assert.equal((await al(`/api/search?q=${q}`)).status, 400);
});

test('deneme oynatıcısı: boşken kumanda çalışmaz, eklenen ilk şarkı başlar', () => {
  const p = createDemoPlayer([], () => simdi);
  assert.equal(p.getState().title, null);
  for (const ad of ['togglePause', 'skip', 'shuffle', 'cycleLoop']) assert.equal(p[ad](), false, ad);
  assert.equal(p.seek(5), false);
  assert.equal(p.add({ videoId: 'a', title: 'A', duration: null }), true);
  assert.equal(p.add(parcalar[1]), false);
  simdi += 5000;
  assert.equal(p.getState().position, 5); // süresi bilinmeyen şarkı da ilerler
  p.skip();
  p.skip();
  assert.equal(p.getState().title, null);
});

test('deneme oynatıcısı: konum ilerler, duraklar, şarkı bitince sıradakine geçer', () => {
  const p = createDemoPlayer(parcalar, () => simdi);
  simdi += 10_000;
  assert.equal(p.getState().position, 10);
  p.togglePause();
  simdi += 10_000;
  assert.equal(p.getState().position, 10);
  p.togglePause();
  simdi += 95_000;
  assert.equal(p.getState().title, 'B');
});
