"use strict";

async function reportCatalogPlayback(catalog, token, uid, event) {
  if (!event.albumId) {
    const [track] = await catalog.getTracks(token, [event.trackId]);
    if (!track || !track.albumId) {
      const error = new Error("У трека нет альбома для истории");
      error.status = 404;
      throw error;
    }
    event = { ...event, albumId: track.albumId };
  }
  return catalog.reportPlayback(token, uid, event);
}

module.exports = { reportCatalogPlayback };
