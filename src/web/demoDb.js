// Denemeler ve testler için bellekte boş bir veritabanı: better-sqlite3 yerine Node'un kendi SQLite'ı kullanılır,
// migration'lar ve repolardaki SQL gerçeğin aynısıdır. Repolar yüklenmeden önce çağrılmalı.
const fs = require('node:fs');
const path = require('node:path');

function installMemoryDb() {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const migrations = path.join(__dirname, '../database/migrations');
  for (const file of fs.readdirSync(migrations).sort()) db.exec(fs.readFileSync(path.join(migrations, file), 'utf8'));
  db.transaction = (fn) => (...args) => {
    db.exec('BEGIN');
    try {
      const result = fn(...args);
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };
  const id = require.resolve('../database/db');
  require.cache[id] = { id, filename: id, loaded: true, exports: db };
  return db;
}

module.exports = { installMemoryDb };
