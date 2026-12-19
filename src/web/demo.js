// Siteyi Discord'suz dener: `npm run site`, ardından http://localhost:3210
// Oynatıcı sahtedir, arama gerçektir; ekonomi, seviye ve komutlar botun kendi koduyla, bellekteki örnek verilerle çalışır.
const { createWebServer } = require('./server');
const { installMemoryDb } = require('./demoDb');

const LOOP_MODES = ['kapali', 'sarki', 'kuyruk'];
const EMPTY = { title: null, queue: [], position: 0, paused: false };

function createDemoPlayer(tracks = [], now = Date.now) {
  const queue = [...tracks];
  let current = queue.shift();
  let loop = 'kapali';
  let paused = false;
  let offset = 0; // `since` anındaki konum (sn)
  let since = now();
  let notify = () => {};

  const length = () => current.duration ?? Infinity;
  const position = () => Math.min(length(), offset + (paused ? 0 : (now() - since) / 1000));
  const setPosition = (seconds) => {
    offset = Math.min(seconds, length());
    since = now();
  };

  function next(skipped) {
    if (loop === 'sarki' && !skipped) queue.unshift(current);
    else if (loop === 'kuyruk') queue.push(current);
    current = queue.shift();
    paused = false;
    offset = 0;
    since = now();
    notify();
  }

  // Çalan şarkı yokken kumandalar false döner, sunucu bunu 409 olarak iletir.
  const whilePlaying = (action) => (value) => {
    if (!current) return false;
    action(value);
    notify();
    return true;
  };

  return {
    getState() {
      if (current && position() >= length()) next(false);
      return current ? { ...current, position: position(), paused, loop, channel: 'Deneme kanalı', queue } : EMPTY;
    },
    onChange: (fn) => (notify = fn),
    add(track) {
      const started = !current;
      queue.push(track);
      if (started) {
        current = queue.shift();
        paused = false;
        setPosition(0);
      }
      notify();
      return started;
    },
    seek: whilePlaying(setPosition),
    togglePause: whilePlaying(() => {
      setPosition(position());
      paused = !paused;
    }),
    skip: () => (current ? next(true) : false),
    shuffle: whilePlaying(() => queue.reverse()),
    cycleLoop: whilePlaying(() => (loop = LOOP_MODES[(LOOP_MODES.indexOf(loop) + 1) % LOOP_MODES.length])),
  };
}

const GUILD = { id: '1', name: 'Deneme sunucusu' };
// [ad, bakiye, XP, envanter]
const MEMBERS = [
  ['pyo', 2650, 1840, { cay: 1 }],
  ['furkan', 8420, 5210, { kasa: 1, nazar: 2 }],
  ['deniz',4100, 3675, { kravat: 1 }],
  ['onat', 1275, 2480, { simit: 3 }],
  ['elif', 640, 960, {}],
  ['mert', 90, 310, {}],
];

function createDemoSite() {
  process.env.DISCORD_TOKEN ||= 'demo'; // config.js boş bırakılmasına izin vermiyor, bağlantı kurulmaz
  installMemoryDb();
  const { createSite } = require('./site');
  const economyRepo = require('../database/repositories/economyRepo');
  const inventoryRepo = require('../database/repositories/inventoryRepo');
  const levelsRepo = require('../database/repositories/levelsRepo');
  require('../utils/inflation').runIfDue(); // sayacı başlatır

  const users = MEMBERS.map(([name], i) => ({ id: String(101 + i), username: name, tag: name, bot: false }));
  MEMBERS.forEach(([, balance, xp, items], i) => {
    economyRepo.addBalance(GUILD.id, users[i].id, balance);
    levelsRepo.addXp(GUILD.id, users[i].id, xp);
    for (const [item, quantity] of Object.entries(items)) inventoryRepo.addItem(GUILD.id, users[i].id, item, quantity);
  });

  const client = {};
  require('../handlers/loadCommands')(client);
  return {
    site: createSite({ commands: client.commands, guild: GUILD, getUsers: () => users, demo: true }),
    getUser: () => users[0],
  };
}

if (require.main === module) {
  const port = Number(process.env.WEB_PORT) || 3210;
  createWebServer({ player: createDemoPlayer(), ...createDemoSite(), search: require('./search').createSearch() }).listen(port, '127.0.0.1', () => console.log(`Deneme sitesi: http://localhost:${port}`));
}

module.exports = { createDemoPlayer, createDemoSite };
