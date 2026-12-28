"""Instrument a disposable Simulator-only copy of YMM; never modify release inputs."""
import array, math, shutil, sys, wave
from pathlib import Path
here = Path(__file__).resolve().parent
repo = here.parent.parent
staged = Path(sys.argv[1]).resolve()
if staged == repo / 'ios' or staged.exists():
    raise SystemExit('Pass a new, empty staging destination')
shutil.copytree(repo / 'ios', staged)
ui = staged / 'Resources' / 'WebUI'
shutil.copytree(repo / 'build' / 'ios-shell', ui)
shutil.copyfile(here / 'probe.js', ui / 'qa-probe.js')
html = ui/'app.html'
text = html.read_text()
assert '<head>' in text and 'src="/js/ios-direct-api.js?' in text
# No account, external assets, analytics, platform music URLs, or audio downloads.
# Keep the real YMM JS, WKWebView, owner policy, localhost service and background modes.
text = text.replace('<head>', '''<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; media-src 'self' blob: data:">
<script src="/qa-probe.js"></script>''', 1)
import re
text, count = re.subn(r'<script src="/js/ios-direct-api\.js[^"]*"></script>', '', text)
assert count == 1
html.write_text(text)
for number,seconds in [(1,90),(2,12),(3,12)]:
    with wave.open(str(ui/f'probe{number}.wav'),'wb') as f:
        f.setparams((1,2,16000,0,'NONE','not compressed'))
        # Nonmusical audible test signal, not commercial recordings.
        samples=array.array('h',(round(720*math.sin(2*math.pi*(200+number*100)*i/16000)) for i in range(16000*seconds)))
        if sys.byteorder!='little': samples.byteswap()
        f.writeframes(samples.tobytes())
source=staged/'Sources'/'AppDelegate.swift'
s=source.read_text()
anchor='        web = WKWebView(frame: .zero, configuration: config)'
assert s.count(anchor)==1
source.write_text(s.replace(anchor,'''        config.userContentController.add(YMMProbeReporter(), name: "ymmProbe")
        let requestedProbe = ProcessInfo.processInfo.environment["YMM_QA_MODE"] ?? "ended"
        let probeMode = ["ended", "skip", "replacement"].contains(requestedProbe) ? requestedProbe : "ended"
        config.userContentController.addUserScript(WKUserScript(source: "window.ymmProbeMode='\\(probeMode)'", injectionTime: .atDocumentStart, forMainFrameOnly: true))
'''+anchor)+'''
// Included in the disposable Simulator host only, never in the release build.
final class YMMProbeReporter: NSObject, WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url,
              url.host == "127.0.0.1", url.port == 18739,
              var row = message.body as? [String: Any] else { return }
        row["nativeBackground"] = UIApplication.shared.applicationState == .background
        let requested = ProcessInfo.processInfo.environment["YMM_QA_MODE"] ?? "ended"
        let mode = ["ended", "skip", "replacement"].contains(requested) ? requested : "ended"
        let file = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("qa-"+mode+".jsonl")
        guard var data = try? JSONSerialization.data(withJSONObject: row) else { return }
        data.append(10)
        if !FileManager.default.fileExists(atPath:file.path) { FileManager.default.createFile(atPath:file.path,contents:nil) }
        guard let handle = try? FileHandle(forWritingTo:file) else { return }
        defer { try? handle.close() }
        handle.seekToEndOfFile()
        handle.write(data)
    }
}
''')
