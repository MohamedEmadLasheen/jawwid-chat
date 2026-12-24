import CoreImage
import Flutter
import UIKit
import Vision

/**
 * PD-90 stickers: cuts the subject out of a photo, ON THE PHONE (no outside service).
 *
 * Channel `jawwid/background_remover`, method `remove` with `{ bytes: <upright PNG> }`.
 * Answers PNG bytes with a transparent background, or null when it cannot be done:
 * iOS older than 17 (Vision's foreground-instance mask starts there), no subject found,
 * or any error. Dart then falls back to a rounded-corner crop -- the person is never blocked.
 */
enum StickerCutout {
  private static let channelName = "jawwid/background_remover"

  static func attach(messenger: FlutterBinaryMessenger) {
    let channel = FlutterMethodChannel(name: channelName, binaryMessenger: messenger)
    channel.setMethodCallHandler { call, result in
      guard
        call.method == "remove",
        let args = call.arguments as? [String: Any],
        let typed = args["bytes"] as? FlutterStandardTypedData
      else {
        result(nil)
        return
      }
      guard #available(iOS 17.0, *) else {
        result(nil)
        return
      }
      let data = typed.data
      DispatchQueue.global(qos: .userInitiated).async {
        let png = cutout(data)
        DispatchQueue.main.async {
          result(png.map { FlutterStandardTypedData(bytes: $0) })
        }
      }
    }
  }

  @available(iOS 17.0, *)
  private static func cutout(_ data: Data) -> Data? {
    guard let input = CIImage(data: data) else { return nil }
    let handler = VNImageRequestHandler(ciImage: input, options: [:])
    let request = VNGenerateForegroundInstanceMaskRequest()
    do {
      try handler.perform([request])
      guard let observation = request.results?.first, !observation.allInstances.isEmpty else { return nil }
      let buffer = try observation.generateMaskedImage(
        ofInstances: observation.allInstances,
        from: handler,
        croppedToInstancesExtent: false
      )
      let image = CIImage(cvPixelBuffer: buffer)
      let context = CIContext()
      guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
      return context.pngRepresentation(of: image, format: .RGBA8, colorSpace: colorSpace)
    } catch {
      return nil
    }
  }
}
