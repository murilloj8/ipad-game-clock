// Generates media/keepawake.mp4: a 4-second, 64×64 black H.264 video with a
// silent AAC audio track. While it plays (unmuted, visible, not looping),
// iOS/iPadOS WebKit keeps the display awake. This is the fallback used when
// the Screen Wake Lock API is missing or silently ineffective.
//
// WebKit only blocks display sleep for media that has BOTH video and audio,
// is not muted, is not looping and is visible in the viewport, hence the
// silent audio track (see js/keepawake.js).
//
// Usage (macOS): npm run keepawake   (writes js/keepawake-video.js via scripts/make-keepawake.mjs)
import AVFoundation
import CoreVideo

let outURL = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "media/keepawake.mp4")
try? FileManager.default.removeItem(at: outURL)

let width = 64, height = 64, fps: Int32 = 10, seconds = 4
let sampleRate = 44_100

let writer = try AVAssetWriter(outputURL: outURL, fileType: .mp4)

let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: width,
    AVVideoHeightKey: height,
    AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: 16_000,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264BaselineAutoLevel,
    ],
])
videoInput.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: videoInput, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
    kCVPixelBufferWidthKey as String: width,
    kCVPixelBufferHeightKey as String: height,
])

let audioInput = AVAssetWriterInput(mediaType: .audio, outputSettings: [
    AVFormatIDKey: kAudioFormatMPEG4AAC,
    AVSampleRateKey: sampleRate,
    AVNumberOfChannelsKey: 1,
    AVEncoderBitRateKey: 32_000,
])
audioInput.expectsMediaDataInRealTime = false

writer.add(videoInput)
writer.add(audioInput)
guard writer.startWriting() else { fatalError("startWriting failed: \(String(describing: writer.error))") }
writer.startSession(atSourceTime: .zero)

let group = DispatchGroup()

// Video: opaque black frames.
group.enter()
var frame = 0
let totalFrames = Int(fps) * seconds
videoInput.requestMediaDataWhenReady(on: DispatchQueue(label: "video")) {
    while videoInput.isReadyForMoreMediaData {
        if frame >= totalFrames {
            videoInput.markAsFinished()
            group.leave()
            return
        }
        var buffer: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &buffer)
        guard let pb = buffer else { fatalError("no pixel buffer") }
        CVPixelBufferLockBaseAddress(pb, [])
        let base = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: UInt8.self)
        let size = CVPixelBufferGetDataSize(pb)
        for i in stride(from: 0, to: size, by: 4) { base[i] = 0; base[i + 1] = 0; base[i + 2] = 0; base[i + 3] = 255 }
        CVPixelBufferUnlockBaseAddress(pb, [])
        adaptor.append(pb, withPresentationTime: CMTime(value: CMTimeValue(frame), timescale: fps))
        frame += 1
    }
}

// Audio: digital silence.
var asbd = AudioStreamBasicDescription(
    mSampleRate: Double(sampleRate), mFormatID: kAudioFormatLinearPCM,
    mFormatFlags: kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked,
    mBytesPerPacket: 2, mFramesPerPacket: 1, mBytesPerFrame: 2, mChannelsPerFrame: 1,
    mBitsPerChannel: 16, mReserved: 0)
var format: CMAudioFormatDescription?
CMAudioFormatDescriptionCreate(allocator: nil, asbd: &asbd, layoutSize: 0, layout: nil,
                               magicCookieSize: 0, magicCookie: nil, extensions: nil, formatDescriptionOut: &format)
group.enter()
var position = 0
let totalSamples = sampleRate * seconds
audioInput.requestMediaDataWhenReady(on: DispatchQueue(label: "audio")) {
    while audioInput.isReadyForMoreMediaData {
        if position >= totalSamples {
            audioInput.markAsFinished()
            group.leave()
            return
        }
        let count = min(4_410, totalSamples - position)
        var block: CMBlockBuffer?
        CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: count * 2,
                                           blockAllocator: nil, customBlockSource: nil, offsetToData: 0,
                                           dataLength: count * 2, flags: kCMBlockBufferAssureMemoryNowFlag,
                                           blockBufferOut: &block)
        CMBlockBufferFillDataBytes(with: 0, blockBuffer: block!, offsetIntoDestination: 0, dataLength: count * 2)
        var sample: CMSampleBuffer?
        CMAudioSampleBufferCreateReadyWithPacketDescriptions(
            allocator: nil, dataBuffer: block!, formatDescription: format!, sampleCount: count,
            presentationTimeStamp: CMTime(value: CMTimeValue(position), timescale: CMTimeScale(sampleRate)),
            packetDescriptions: nil, sampleBufferOut: &sample)
        audioInput.append(sample!)
        position += count
    }
}

group.wait()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
if writer.status != .completed { fatalError("write failed: \(String(describing: writer.error))") }
let bytes = (try? FileManager.default.attributesOfItem(atPath: outURL.path)[.size] as? Int) ?? 0
print("\(outURL.path): \(bytes) bytes")
