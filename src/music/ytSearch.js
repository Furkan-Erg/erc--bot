// yt-search, sayfada tanımadığı tek bir sonuç görünce (örn. YouTube'un yeni sanatçı kartı) bulduğu videoları da atıp
// hata veriyor. Burada kütüphane, okuyabildiği sonuçları verecek şekilde yüklenir; hiç sonuç yoksa hata aynen gelir.
// shortcut: 2.13.1'in kaynak satırına bağlı (satır değişirse kütüphane olduğu gibi çalışır); düzeltilmiş sürüm çıkınca sil.
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const dosya = require.resolve('yt-search');
const kutuphane = new Module(dosya, module);
kutuphane.filename = dosya;
kutuphane.paths = Module._nodeModulePaths(path.dirname(dosya));
kutuphane._compile(fs.readFileSync(dosya, 'utf8').replace('if (errors.length) {', 'if (errors.length && !results.length) {'), dosya);

module.exports = kutuphane.exports;
