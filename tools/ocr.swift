import CoreGraphics
import Foundation
import PDFKit
import Vision

// PDFの決めたページを画像にして、Macの文字認識で読む。
// 使い方: ocr <pdf> <out.json> pages=1,2,5
struct Line: Codable { var text: String; var conf: Float; var x: Double; var y: Double; var w: Double; var h: Double }
struct Page: Codable { var page: Int; var lines: [Line] }

func stop(_ text: String) -> Never {
  FileHandle.standardError.write(Data((text + "\n").utf8))
  exit(1)
}

let args = CommandLine.arguments
guard args.count == 4, args[3].hasPrefix("pages=") else { stop("使い方: ocr <pdf> <out.json> pages=1,2,5") }
guard let doc = PDFDocument(url: URL(fileURLWithPath: args[1])) else { stop("PDFを開けませんでした") }
let pages = args[3].dropFirst(6).split(separator: ",").compactMap { Int($0) }.filter { $0 >= 1 && $0 <= doc.pageCount }

/// 200dpiの画像にする。
func render(_ page: PDFPage) -> CGImage? {
  let scale = 200.0 / 72
  let box = page.bounds(for: .cropBox)
  let turned = page.rotation % 180 != 0
  let width = Int((turned ? box.height : box.width) * scale), height = Int((turned ? box.width : box.height) * scale)
  guard let c = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
  c.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
  c.fill(CGRect(x: 0, y: 0, width: width, height: height))
  c.interpolationQuality = .high
  c.scaleBy(x: scale, y: scale)
  page.draw(with: .cropBox, to: c)
  return c.makeImage()
}

do {
  var out: [Page] = []
  for n in pages {
    guard let page = doc.page(at: n - 1), let image = render(page) else { continue }
    let ask = VNRecognizeTextRequest()
    ask.recognitionLevel = .accurate
    ask.recognitionLanguages = ["ja-JP", "en-US"]
    ask.usesLanguageCorrection = true
    try VNImageRequestHandler(cgImage: image).perform([ask])
    // 位置は、左上を0とした割合で返す。
    out.append(Page(page: n, lines: (ask.results ?? []).compactMap { o in
      guard let c = o.topCandidates(1).first else { return nil }
      let b = o.boundingBox
      return Line(text: c.string, conf: c.confidence, x: b.minX, y: 1 - b.maxY, w: b.width, h: b.height)
    }))
  }
  try JSONEncoder().encode(out).write(to: URL(fileURLWithPath: args[2]))
} catch {
  stop("\(error)")
}
