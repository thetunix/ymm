package com.ymm.music;

import java.io.IOException;
import org.junit.Test;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.fail;

public class ReleaseUpdateTest {
    @Test public void combinedNext2AndLegacyFallback() throws Exception {
        String pkg = "com.ymm.music.next2";
        assertEquals("v0.9.37", ReleaseUpdate.releaseTag(pkg,"0.9.37","v0.9.37"));
        assertEquals("android-next2-v0.9.37", ReleaseUpdate.releaseTag(pkg,"0.9.37","android-next2-v0.9.37"));
        assertEquals("android-next2-v0.9.37", ReleaseUpdate.releaseTag(pkg,"0.9.37",""));
        assertEquals("android-next-v0.9.37", ReleaseUpdate.releaseTag("com.ymm.music.next","0.9.37",""));
        assertEquals("v0.9.37", ReleaseUpdate.releaseTag("com.ymm.music","0.9.37",""));
    }

    @Test public void refusesUnrelatedTagsAndPackages() throws Exception {
        String pkg = "com.ymm.music.next2";
        for (String tag : new String[]{"v0.9.38","v0.9.37-ios","android-next-v0.9.37","https://evil.example/","../v0.9.37"}) {
            try { ReleaseUpdate.releaseTag(pkg,"0.9.37",tag); fail(tag); } catch (IOException expected) {}
        }
        try { ReleaseUpdate.releaseTag("com.ymm.music.next","0.9.37","v0.9.37"); fail(); } catch (IOException expected) {}
        try { ReleaseUpdate.releaseTag("com.ymm.music","0.9.37","android-next2-v0.9.37"); fail(); } catch (IOException expected) {}
        try { ReleaseUpdate.releaseTag("com.example","0.9.37","v0.9.37"); fail(); } catch (IOException expected) {}
        try { ReleaseUpdate.releaseTag(pkg,"../","v../"); fail(); } catch (IOException expected) {}
    }
}
