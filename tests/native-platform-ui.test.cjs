const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../public/js/app.js'),'utf8');

assert.match(source,/const nativeMobileApp=Boolean\(window\.ymmIOS\|\|window\.ymmAndroid\)/);
assert.match(source,/if\(nativeMobileApp&&v==='moderation'\)v='home';/);
assert.match(source,/if\(nativeMobileApp\)\{setActive\('home'\);showHome\(\);return;\}/);
assert.match(source,/if\(me\.admin&&!nativeMobileApp\)/);
assert.match(source,/desktopPlayer\?settingSwitch\('desktopLyrics'/);
assert.match(source,/desktopPlayer\?settingSelect\('desktopMaterial'/);
assert.match(source,/desktopPlayer\?settingSwitch\('desktopFullTranslucent'/);
assert.match(source,/nativeMobileApp\?'':zoomSettingsMarkup\(\)/);
assert.match(source,/dataDirectorySettingsMarkup\(\)/);
console.log('Native platform UI: website moderation retained; mobile moderation and desktop-only settings hidden');
