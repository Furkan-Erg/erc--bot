-- Süren blackjack ellerinin bahisleri; bot yeniden başlarsa açılışta iade edilir.
CREATE TABLE IF NOT EXISTS open_bets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  amount INTEGER NOT NULL
);
