package com.ymm.music;

import org.junit.Test;
import static org.junit.Assert.*;

public class ExportNameTest {
    @Test public void savesAudioWithItsNameAndType() {
        ExportName opus = ExportName.of("Мой трек.opus", "audio/ogg", 100);
        assertEquals("Мой трек",opus.stem);
        assertEquals(".opus",opus.extension); assertEquals("audio/ogg",opus.mime);
        ExportName wav = ExportName.of("folder/recording.wav", "application/octet-stream", 100);
        assertEquals("recording",wav.stem); assertEquals(".wav",wav.extension); assertEquals("audio/wav",wav.mime);
    }
    @Test public void keepsBackupAndDiagnosticTypesAndSafeBasenames() {
        ExportName zip = ExportName.of("", "application/zip", 100);
        assertEquals("YMM-export-100",zip.stem); assertEquals(".zip",zip.extension);
        assertEquals(".json",ExportName.of("", "application/json; charset=utf-8", 100).extension);
        ExportName other = ExportName.of("../bad.exe", "", 100);
        assertEquals("bad",other.stem); assertEquals(".bin",other.extension);
    }
}
