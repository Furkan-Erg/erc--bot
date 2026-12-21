// "Sırayı düzenle" listesinin kaydedilmemiş hâli. Sunucunun müzik durumunda kişi başına bir taslak tutulur; oklar ve
// ✖ yalnız taslağı değiştirir, sıra ancak "Kaydet"e basınca değişir. Bot kanaldan çıkınca taslaklar da gider.
const SAYFA_BOYU = 6; // satır başına 5 bileşen; Discord bir mesajda en çok 40 bileşen kabul eder
const ZAMAN_ASIMI_MS = 10 * 60_000; // liste kapatılıp unutulursa "düzenliyor" yazısı sonsuza dek kalmasın

let sayac = 0;
const taslaklar = (state) => (state.taslaklar ??= new Map()); // kişi -> { id, ad, ilk, sira, sayfa, son }

function ac(state, kisi, simdi = Date.now()) {
  const taslak = { id: String(++sayac), ad: kisi.ad, ilk: [...state.queue], sira: [...state.queue], sayfa: 0, son: simdi };
  taslaklar(state).set(kisi.id, taslak);
  return taslak;
}

// Düğmedeki kimlik tutmuyorsa liste yeniden açılmış, kapatılmış ya da uzun süre dokunulmamıştır.
function bul(state, userId, id, simdi = Date.now()) {
  const taslak = taslaklar(state).get(userId);
  if (taslak?.id !== id || simdi - taslak.son > ZAMAN_ASIMI_MS) return null;
  taslak.son = simdi;
  return taslak;
}

const kapat = (state, userId) => taslaklar(state).delete(userId);

// Şu an sırayı düzenleyenlerin adları; süresi geçen taslaklar bu sırada silinir.
function duzenleyenler(state, haricId, simdi = Date.now()) {
  const adlar = [];
  for (const [kisi, taslak] of taslaklar(state)) {
    if (simdi - taslak.son > ZAMAN_ASIMI_MS) taslaklar(state).delete(kisi);
    else if (kisi !== haricId) adlar.push(taslak.ad);
  }
  return adlar;
}

const sayfaSayisi = (taslak) => Math.max(1, Math.ceil(taslak.sira.length / SAYFA_BOYU));
const degisti = (taslak) => taslak.sira.length !== taslak.ilk.length || taslak.sira.some((s, i) => s !== taslak.ilk[i]);

// Şarkıyı `hedef` yerine taşır; sayfa şarkıyı gösterecek şekilde kayar.
function tasi(taslak, yer, hedef) {
  const yeni = Math.max(0, Math.min(hedef, taslak.sira.length - 1));
  taslak.sira.splice(yeni, 0, ...taslak.sira.splice(yer, 1));
  taslak.sayfa = Math.floor(yeni / SAYFA_BOYU);
}

function sil(taslak, yer) {
  taslak.sira.splice(yer, 1);
  taslak.sayfa = Math.min(taslak.sayfa, sayfaSayisi(taslak) - 1);
}

// Taslağı şimdiki sıraya uygular: liste açıkken eklenen şarkılar sona eklenir, bu arada çalınan ya da başkasının
// çıkardığı şarkılar geri gelmez.
function uygula(taslak, queue) {
  const simdiki = new Set(queue);
  const ilk = new Set(taslak.ilk);
  return [...taslak.sira.filter((s) => simdiki.has(s)), ...queue.filter((s) => !ilk.has(s))];
}

module.exports = { SAYFA_BOYU, ZAMAN_ASIMI_MS, ac, bul, kapat, duzenleyenler, sayfaSayisi, degisti, tasi, sil, uygula };
