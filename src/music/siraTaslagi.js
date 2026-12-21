// "Sırayı düzenle" listesinin kaydedilmemiş hâli. Her kişinin tek taslağı olur; oklar ve ✖ yalnız taslağı
// değiştirir, sıra ancak "Kaydet"e basınca değişir.
const SAYFA_BOYU = 6; // satır başına 5 bileşen; Discord bir mesajda en çok 40 bileşen kabul eder

// shortcut: kaydedilmeyen taslak kişi listeyi yeniden açana dek bellekte kalır (kişi başına bir tane), çok sunucuda büyürse süre koy.
const taslaklar = new Map(); // "sunucu:kişi" -> { id, ilk, sira, sayfa }
let sayac = 0;

const anahtar = (guildId, userId) => `${guildId}:${userId}`;

function ac(guildId, userId, queue) {
  const taslak = { id: String(++sayac), ilk: [...queue], sira: [...queue], sayfa: 0 };
  taslaklar.set(anahtar(guildId, userId), taslak);
  return taslak;
}

// Düğmedeki kimlik tutmuyorsa liste yeniden açılmış ya da kapatılmıştır.
function bul(guildId, userId, id) {
  const taslak = taslaklar.get(anahtar(guildId, userId));
  return taslak?.id === id ? taslak : null;
}

const kapat = (guildId, userId) => taslaklar.delete(anahtar(guildId, userId));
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

module.exports = { SAYFA_BOYU, ac, bul, kapat, sayfaSayisi, degisti, tasi, sil, uygula };
