"use strict";

function playbackReportMetadata(body) {
  const reportedAt = Date.parse(body.reportedAt);
  return {
    playlistId: typeof body.playlistId === "string" && /^\d{1,20}:\d{1,20}$/.test(body.playlistId) ? body.playlistId : undefined,
    historyGroup: typeof body.historyGroup === "string" && /^\d{17}-\d{10}$/.test(body.historyGroup) ? body.historyGroup : undefined,
    reportedAt: Number.isFinite(reportedAt) ? new Date(reportedAt).toISOString() : undefined,
    station: /^[a-z0-9_-]+:[a-z0-9_-]+$/i.test(body.station || "") ? body.station : undefined,
    batchId: typeof body.batchId === "string" && /^[a-z0-9._-]{1,160}$/i.test(body.batchId) ? body.batchId : undefined,
    seek: body.seek === true,
    pause: body.pause === true,
    changedTrack: body.changedTrack === true,
  };
}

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

module.exports = { reportCatalogPlayback, playbackReportMetadata };
