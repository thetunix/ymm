"use strict";
const { DEBUG } = require("./config");

function log(...a) { if (DEBUG) console.log(new Date().toISOString(), ...a); }

module.exports = { log };
