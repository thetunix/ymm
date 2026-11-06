"use strict";
// Точка входа: только запуск сервера. Вся логика разнесена по src/.
require("./src/load-env")();
const { server } = require("./src/router");
const cfg = require("./src/config");
const { log } = require("./src/log");
const { runSeedIfNeeded } = require("./src/seed");

runSeedIfNeeded();

server.listen(cfg.PORT, cfg.HOST, () => {
  log("YMM app on http://" + cfg.HOST + ":" + cfg.PORT, "debug=" + cfg.DEBUG);
});
