// A Finder window background for the two draggable icons. Points match macos-dmg.py.
import AppKit
let target = URL(fileURLWithPath: CommandLine.arguments[1],isDirectory:true)
for scale in [1,2] {
  let size = NSSize(width: 562, height: 320)
  let image = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:562*scale,pixelsHigh:320*scale,
    bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,
    bytesPerRow:0,bitsPerPixel:0)!
  image.size = size
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:image)
  NSGradient(starting:NSColor(white:0.995,alpha:1),ending:NSColor(white:0.941,alpha:1))!
    .draw(in:NSRect(origin:.zero,size:size),angle:-90)
  func center(_ text:String, y:CGFloat, pt:CGFloat, bold:Bool) {
    let attrs:[NSAttributedString.Key:Any] = [
      .font:NSFont.systemFont(ofSize:pt,weight:bold ? .semibold : .regular),
      .foregroundColor:NSColor(white:bold ? 0.12:0.37,alpha:1)]
    let string = NSString(string:text)
    string.draw(at:NSPoint(x:(size.width-string.size(withAttributes:attrs).width)/2,y:y),withAttributes:attrs)
  }
  center("Fileply를 응용 프로그램 폴더로 끌어놓으세요", y:258,pt:20,bold:true)
  center("Drag Fileply to Applications",y:232,pt:14,bold:false)
  let arrow=NSBezierPath()
  arrow.lineCapStyle = .round
  arrow.lineJoinStyle = .round
  arrow.lineWidth=3
  arrow.move(to:NSPoint(x:250,y:147))
  arrow.line(to:NSPoint(x:312,y:147))
  arrow.move(to:NSPoint(x:299,y:160))
  arrow.line(to:NSPoint(x:312,y:147))
  arrow.line(to:NSPoint(x:299,y:134))
  NSColor(white:0.42,alpha:1).setStroke()
  arrow.stroke()
  NSGraphicsContext.restoreGraphicsState()
  let file = scale == 1 ? "installer.png" : "installer@2x.png"
  try image.representation(using:.png,properties:[:])!.write(to:target.appendingPathComponent(file))
}
