import fs from 'node:fs/promises';
import {inheritedPreviewRecords} from './inherited-preview.mjs';
import {publicUploadAlbum,publicTrackCover,publicAlbumCover} from './library-preview.mjs';
const [a,b]=process.argv.slice(2);
if(!a||!b)throw Error('Usage: node scripts/needed-public-albums.mjs custom_tracks.json list_v2.json');
const owner=JSON.parse(await fs.readFile(a,'utf8')),raw=JSON.parse(await fs.readFile(b,'utf8'));
const inherited=inheritedPreviewRecords(owner,raw),ids=new Set(),numeric=v=>/^[1-9][0-9]{0,19}$/.test(String(v||''));
for(const [id,t] of inherited.tracks){if(numeric(t.albumId)&&!t.cover&&!publicTrackCover(owner,id)&&!publicAlbumCover(owner,t.albumId))ids.add(t.albumId);}
for(const id of Object.keys(owner.uploads||{})){const parent=publicUploadAlbum(owner,id);if(numeric(parent)&&!publicTrackCover(owner,id)&&!publicAlbumCover(owner,parent))ids.add(parent);}
console.log([...ids].sort().join(' '));
