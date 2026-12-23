'use strict';
const { chromium } = require(process.env.YMM_PLAYWRIGHT || 'playwright');

// Default to the Chromium installed by `playwright install chromium`.
// Local developers may explicitly select a branded browser or an executable.
exports.launchChromium = () => chromium.launch({
  headless: true,
  ...(process.env.YMM_TEST_CHROMIUM ? { executablePath: process.env.YMM_TEST_CHROMIUM } :
    process.env.YMM_TEST_BROWSER ? { channel: process.env.YMM_TEST_BROWSER } : {}),
});
