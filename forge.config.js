"use strict";

module.exports = {
  buildIdentifier: process.env.YMM_BUILD_ID || undefined,
  packagerConfig: {
    asar: true,
    name: "YMM Music",
    executableName: "YMM Music",
    // Optional offline source for Electron's already cached ZIP. This avoids a
    // network-only SHASUM request during packaging on unstable connections.
    electronZipDir: process.env.YMM_ELECTRON_ZIP_DIR || undefined,
    protocols: [
      { name: "YMM Music track links", schemes: ["ymm"] },
    ],
    ignore: [
      /^\/logs(?:\/|$)/,
      /^\/data(?:\/|$)/,
      /^\/out(?:\/|$)/,
      /^\/\.env(?:\.|$)/,
      /^\/server\.(?:stdout|stderr)\.log$/,
      /^\/\.e2e-[^/]*(?:\/|$)/,
      /^\/transition-ui\.(?:stdout|stderr)\.log$/,
      /^\/cmh2?-\d+\.png$/,
      /^\/(?:mobile-ui|electron-smoke)\.(?:stdout|stderr)\.log$/,
      /^\/(?:mobile-player|artist-(?:top|mid|low|transition))[^/]*\.(?:png|jpe?g)$/,
      /^\/ymmodsite(?:_\d+)?\.zip$/,
      /^\/icons-preview\.html$/,
    ],
  },
  makers: [
    {
      name: "@electron-forge/maker-squirrel",
      config: { name: "ymm_music" },
    },
    {
      name: "@electron-forge/maker-zip",
      platforms: ["win32"],
    },
  ],
};
