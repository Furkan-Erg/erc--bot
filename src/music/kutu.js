// Müzik mesajlarının ortak kutusu (Discord'un yeni mesaj bileşenleri). Bu biçimde gönderilen mesaj sonradan embed'e çevrilemez.
const { ContainerBuilder, MessageFlags, TextDisplayBuilder, escapeMarkdown } = require('discord.js');

const metin = (icerik) => new TextDisplayBuilder().setContent(icerik);
// Kullanıcı ya da video adı yazılabildiği için hiçbir etiket bildirim göndermez.
const govde = (kutu) => ({ components: [kutu], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
const notKutusu = (icerik) => govde(new ContainerBuilder().addTextDisplayComponents(metin(icerik)));

/** Başlığı biçim bozmadan yazar; köşeli parantez bağlantının yazısını erken bitirirdi. */
const duzMetin = (yazi, sinir = 200) =>
  escapeMarkdown(String(yazi ?? '').slice(0, sinir).replace(/\[/g, '(').replace(/\]/g, ')'));

module.exports = { metin, govde, notKutusu, duzMetin };
