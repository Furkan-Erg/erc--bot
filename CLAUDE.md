# ercü-bot

Türkçe Discord botu (discord.js v14, SQLite / better-sqlite3, canvas, YouTube müzik). Kurulum ve komutlar: `README.md`.
Sunucuda Docker'la çalışır; `main`'e push Jenkins ile otomatik deploy eder (`~/CLAUDE.md`, markahost).

## Başlamadan önce

- Oturumun başında, bir iş yapmadan önce `git pull` ile `main`'i güncelle; yeni dal her zaman güncel `main`'den açılır.
  Bu dosya da güncellenmiş olabilir, değiştiyse yeniden oku.

## Bot sade kalır (bu repoda çalışan herkes için)

Bot küçük bir arkadaş sunucusunun botu; her eklenen şey bakım yükü ve hata kaynağı. Bu yüzden:

- **Serbest:** hata düzeltme, var olan bir özelliği hızlandırma, sadeleştirme, daha anlaşılır hâle getirme, test ekleme.
- **Yeni özellikten önce düşün:** yeni komut, buton, panel, pencere ya da ayar istendiğinde koda başlamadan kullanıcıyla
  kısaca şunu konuş: sunucuda bunu gerçekten kim, ne sıklıkla kullanacak; var olan bir şeyle çözülemez mi; en küçük hâli ne.
  Değeri açıksa en küçük hâlini yap. Değeri belirsizse ya da var olan bir şeyin üstüne süs ekliyorsa yapma; nedenini
  dürüstçe söyle, daha küçük bir seçenek öner ya da Furkan'a sorulmasını öner (GitHub issue).
- Var olanı büyütmek yerine sadeleştir: `src/music/musicManager.js` gibi zaten büyük dosyalara yeni dal eklemeden önce
  sadeleştirme yolu ara.
- Yeni npm bağımlılığı, yeni servis ya da veritabanı tablosu Furkan'a sorulmadan eklenmez.
- Bir dal / PR tek bir iş içerir; küçük ve gözden geçirilebilir olur.

## Görev akışı (agentkit, 2026-11-01)

- Ortak akış kullanıcı düzeyinde (`~/.claude/CLAUDE.md`, "Görev akışı"): skill `task-flow`, ajanlar `task-builder`,
  `diff-reviewer`, `doc-scout`. Çıktılar `tasks/NNN/` (gitignore'da). Görev Furkan onaylamadan tamamlanmış sayılmaz.
- Bu repoya özgü: `.claude/agentkit.config.mjs` (değişen .js'e `node --check`, komut dosyasına biçim denetimi; docker
  build yalnız sorulup `ak check N --window` ile) ve `.claude/review-rules.md`.
- **Commit ve push'u Furkan atar** (`.claude/skills/no-auto-commit`, kullanıcının genel "commitle" kuralından önce gelir):
  görev onaylansa da commit atılmaz; değişen dosyalar ve önerilen commit mesajı verilir.
- Yerelde `better-sqlite3` / `canvas` native modülü yok: komutları `require` ederek denemek yanıltır; bot yerelde
  `docker compose up` ile çalışır.
