import Foundation
import AVFoundation
import AudioToolbox
import MediaToolbox

/// Native peaking biquads for progressive MP3/AAC and local files.
/// WebKit is not part of the audio graph. Parameter updates use a try-lock,
/// so the render callback never blocks waiting for the UI.
final class NativeEqualizer {
    private let lock = NSLock()
    private var bands = [Double](repeating: 0, count: 6)
    private var enabled = false
    private var revision = 0

    func configure(enabled: Bool, bands: [Double]) {
        lock.lock()
        self.enabled = enabled
        self.bands = (0..<6).map { i in
            guard bands.indices.contains(i), bands[i].isFinite else { return 0 }
            return min(12, max(-12, bands[i]))
        }
        revision &+= 1
        lock.unlock()
    }

    fileprivate func read(into tap: EqualizerTap) {
        guard lock.try() else { return }
        defer { lock.unlock() }
        guard tap.revision != revision else { return }
        tap.revision = revision
        tap.enabled = enabled
        tap.update(bands)
    }

    func install(on item: AVPlayerItem, track: AVAssetTrack) {
        let state = EqualizerTap(owner: self)
        let retained = Unmanaged.passRetained(state)
        var callbacks = MTAudioProcessingTapCallbacks(
            version: kMTAudioProcessingTapCallbacksVersion_0,
            clientInfo: retained.toOpaque(),
            init: { _, info, storage in storage.pointee = info },
            finalize: { tap in Unmanaged<EqualizerTap>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).release() },
            prepare: { tap, _, format in
                let state = Unmanaged<EqualizerTap>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).takeUnretainedValue()
                state.prepare(format.pointee)
            },
            unprepare: { _ in },
            process: { tap, frames, _, buffers, framesOut, flagsOut in
                let status = MTAudioProcessingTapGetSourceAudio(tap, frames, buffers, flagsOut, nil, framesOut)
                guard status == noErr else { framesOut.pointee = 0; return }
                let state = Unmanaged<EqualizerTap>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).takeUnretainedValue()
                state.process(buffers, frames: Int(framesOut.pointee))
            })
        var tap: Unmanaged<MTAudioProcessingTap>?
        let status = MTAudioProcessingTapCreate(kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tap)
        guard status == noErr, let value = tap else { retained.release(); return }
        let params = AVMutableAudioMixInputParameters(track: track)
        params.audioTapProcessor = value.takeRetainedValue()
        let mix = AVMutableAudioMix()
        mix.inputParameters = [params]
        item.audioMix = mix
    }
}

private struct Biquad {
    var b0: Float = 1, b1: Float = 0, b2: Float = 0, a1: Float = 0, a2: Float = 0
}

fileprivate final class EqualizerTap {
    private let owner: NativeEqualizer
    private let frequencies: [Double] = [60, 170, 350, 1000, 3500, 10000]
    private var rate: Double = 44100
    private var floatPCM = false
    private var channels = 2
    private var coefficients = [Biquad](repeating: Biquad(), count: 6)
    private var z1 = [Float](repeating: 0, count: 48)
    private var z2 = [Float](repeating: 0, count: 48)
    private var headroom: Float = 1
    var revision = -1
    var enabled = false

    init(owner: NativeEqualizer) { self.owner = owner }

    func prepare(_ format: AudioStreamBasicDescription) {
        rate = format.mSampleRate
        channels = Int(format.mChannelsPerFrame)
        floatPCM = format.mFormatID == kAudioFormatLinearPCM &&
            format.mFormatFlags & kAudioFormatFlagIsFloat != 0 &&
            format.mBitsPerChannel == 32 && channels > 0 && channels <= 8 && rate > 0
        revision = -1
        z1 = [Float](repeating: 0, count: 48)
        z2 = [Float](repeating: 0, count: 48)
    }

    func update(_ bands: [Double]) {
        // Conservative bound on the cascade gain prevents clipping even when
        // several positive bands overlap.
        headroom = Float(pow(10, -bands.reduce(0) { $0 + max(0, $1) } / 20))
        for i in 0..<6 {
            let gain = pow(10, bands[i]/40)
            let omega = 2 * Double.pi * min(frequencies[i], rate * 0.45) / rate
            let alpha = sin(omega)/2
            let a0 = 1 + alpha/gain
            coefficients[i] = Biquad(b0: Float((1+alpha*gain)/a0), b1: Float(-2*cos(omega)/a0),
                b2: Float((1-alpha*gain)/a0), a1: Float(-2*cos(omega)/a0), a2: Float((1-alpha/gain)/a0))
        }
        for i in z1.indices { z1[i] = 0; z2[i] = 0 }
    }

    func process(_ list: UnsafeMutablePointer<AudioBufferList>, frames: Int) {
        guard floatPCM, frames > 0 else { return }
        owner.read(into: self)
        guard enabled else { return }
        var channelOffset = 0
        for buffer in UnsafeMutableAudioBufferListPointer(list) {
            let n = Int(buffer.mNumberChannels)
            guard n > 0, channelOffset+n <= channels, let raw = buffer.mData else { return }
            let count = min(frames, Int(buffer.mDataByteSize)/MemoryLayout<Float>.size/n)
            let samples = raw.assumingMemoryBound(to: Float.self)
            for frame in 0..<count {
                for c in 0..<n {
                    let p = frame*n+c
                    var x = samples[p]*headroom
                    let base = (channelOffset+c)*6
                    for i in 0..<6 {
                        let j = base+i, f = coefficients[i]
                        let y = f.b0*x+z1[j]
                        z1[j] = f.b1*x-f.a1*y+z2[j]
                        z2[j] = f.b2*x-f.a2*y
                        x = y
                    }
                    samples[p] = x.isFinite ? min(1,max(-1,x)) : 0
                }
            }
            channelOffset += n
        }
    }
}
