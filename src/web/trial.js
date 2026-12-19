// Botu ve siteyi gerçek Discord'la bu bilgisayarda dener: `npm run deneme` (kurulum README'de, "Web sitesi" bölümünde).
// Veritabanı bellektedir, kapanınca silinir. Derleme isteyen paketler gerekmez; yalnız !caption ve !capsle çalışmaz.
require('dotenv').config();
const { PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error(".env dosyasındaki DISCORD_TOKEN boş. Deneme botunun token'ını yazıp yeniden başlat.");
  process.exit(1);
}
process.env.WEB_URL ||= 'http://localhost:3210';
process.env.FFMPEG_PATH ||= 'ffmpeg';
require('./demoDb').installMemoryDb();

// Token'ın ilk parçası botun kimliğidir.
const invite = new URL('https://discord.com/oauth2/authorize');
invite.search = new URLSearchParams({
  client_id: Buffer.from(token.split('.')[0], 'base64').toString(),
  scope: 'bot',
  permissions: new PermissionsBitField([
    P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles, P.ReadMessageHistory, P.Connect, P.Speak, P.ManageChannels,
  ]).bitfield.toString(),
});
console.log(`Botu sunucuna davet et (bir kez yeter, sonra yeniden başlat): ${invite}`);
require('../index');
