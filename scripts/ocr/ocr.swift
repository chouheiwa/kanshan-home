// 本机文字识别（macOS Vision）：ocr <图片路径>
// 输出 JSON 行数组：[{"text": "...", "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.02, "conf": 0.98}]
// 坐标是 0-1 归一化，y 从上往下。按行（y）再按列（x）排序，方便还原表格。
import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count > 1,
      let image = NSImage(contentsOfFile: CommandLine.arguments[1]),
      let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  FileHandle.standardError.write("无法读取图片\n".data(using: .utf8)!)
  exit(1)
}

let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.usesLanguageCorrection = true
req.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"]

do {
  try VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
} catch {
  FileHandle.standardError.write("识别失败：\(error)\n".data(using: .utf8)!)
  exit(1)
}

var rows: [[String: Any]] = []
for obs in req.results ?? [] {
  guard let top = obs.topCandidates(1).first else { continue }
  let b = obs.boundingBox
  rows.append(["text": top.string, "x": b.minX, "y": 1 - b.maxY, "w": b.width, "h": b.height, "conf": top.confidence])
}
rows.sort { a, b in
  let ay = a["y"] as! CGFloat, by = b["y"] as! CGFloat
  if abs(ay - by) > 0.008 { return ay < by }
  return (a["x"] as! CGFloat) < (b["x"] as! CGFloat)
}
let data = try JSONSerialization.data(withJSONObject: rows, options: [])
FileHandle.standardOutput.write(data)
