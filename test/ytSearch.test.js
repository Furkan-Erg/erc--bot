const assert = require('node:assert');
const { test } = require('node:test');
const dasu = require('dasu');
const ytSearch = require('../src/music/ytSearch');

const video = { videoRenderer: { videoId: 'abcdefghijk', title: { runs: [{ text: 'Sağlam şarkı' }] }, lengthText: { simpleText: '3:05' }, ownerText: { runs: [{ text: 'Sanatçı' }] } } };
// YouTube'un sanatçı kartı: başlık metin değil nesne, içinde de bir video var.
const kart = { card: { title: { dynamicTextViewModel: { text: { content: 'Sanatçı' } } }, badges: [{ label: 'LIVE NOW' }], content: { videoRenderer: { videoId: 'kkkkkkkkkkk' } } } };
const sayfa = (contents) => `<script>var ytInitialData = ${JSON.stringify({ contents: { itemSectionRenderer: { contents } } })};</script>`;

test('ytSearch: okunamayan tek sonuç diğerlerini yok etmez', async (t) => {
  t.mock.method(dasu, 'req', (_params, cevap) => cevap(null, { status: 200 }, sayfa([kart, video])));
  const { videos } = await ytSearch({ query: 'x', pages: 1 });
  assert.deepEqual(videos.map((v) => [v.videoId, v.title, v.seconds]), [['abcdefghijk', 'Sağlam şarkı', 185]]);
});
