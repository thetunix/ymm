package com.ymm.music;
import org.junit.Test;
import static org.junit.Assert.*;
public class MusicDeepLinkTest {
 @Test public void acceptsNamedTracksAndAlbumContext(){
  MusicDeepLink catalog=MusicDeepLink.parse("ymm://track/123?album=456");
  assertNotNull(catalog);assertEquals("123",catalog.trackId);assertEquals("456",catalog.albumId);
  MusicDeepLink shared=MusicDeepLink.parse("ymm://track/u1789457498633213");
  assertNotNull(shared);assertEquals("u1789457498633213",shared.trackId);assertEquals("",shared.albumId);
 }
 @Test public void rejectsUnknownOrAmbiguousInputs(){
  for(String raw:new String[]{"ymm://track/0","ymm://track/u0","ymm://track/123/456","ymm://track/123?album=0","ymm://track/123?album=456&album=7","ymm://track/123?url=https://example.com","ymm://track/123#x","ymm://track/123456789012345678901","ymm://track/%31","ymm://user@track/123","ymm://other/123","https://example.com/track/123"})assertNull(raw,MusicDeepLink.parse(raw));
 }
}
