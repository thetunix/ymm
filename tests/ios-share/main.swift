import Foundation
for (input, track, album) in [("ymm://track/123?album=456", "123", "456"),
                              ("ymm://track/u1789457498633213", "u1789457498633213", "")] {
    guard let url = URL(string: input), let link = MusicDeepLink.parse(url),
          link.trackId == track, link.albumId == album else { fatalError("Valid link rejected") }
}
for input in ["ymm://unrelated/1", "ymm://track/0", "ymm://track/u", "ymm://track/123456789012345678901", "ymm://track/1?album=x", "ymm://track/1?album=1&album=2", "ymm://track/1#fragment"] {
    guard let url = URL(string: input), MusicDeepLink.parse(url) == nil else { fatalError("Invalid link accepted") }
}
print("Swift share link parser: official, custom and invalid fixtures passed")
