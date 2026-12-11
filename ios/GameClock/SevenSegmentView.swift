import SwiftUI

/// Seven-segment geometry, identical to js/segments.js (same units and skew).
enum SegmentGeometry {
    static let W: CGFloat = 60   // digit width
    static let H: CGFloat = 104  // digit height
    static let T: CGFloat = 12   // segment thickness
    static let G: CGFloat = 1.8  // gap between segments
    static let SP: CGFloat = 14  // spacing between cells
    static let PUNCT: CGFloat = 22
    static let skew: CGFloat = tan(6 * .pi / 180)

    static let digits: [Character: Set<Character>] = [
        "0": ["a", "b", "c", "d", "e", "f"],
        "1": ["b", "c"],
        "2": ["a", "b", "d", "e", "g"],
        "3": ["a", "b", "c", "d", "g"],
        "4": ["b", "c", "f", "g"],
        "5": ["a", "c", "d", "f", "g"],
        "6": ["a", "c", "d", "e", "f", "g"],
        "7": ["a", "b", "c"],
        "8": ["a", "b", "c", "d", "e", "f", "g"],
        "9": ["a", "b", "c", "d", "f", "g"],
    ]

    enum Kind { case digit, colon, dot }

    struct Cell {
        let kind: Kind
        let x: CGFloat
    }

    /// Lays out a pattern such as "88:88" or "88.8"; returns cells and total width (incl. lean).
    static func layout(_ pattern: String) -> (cells: [Cell], width: CGFloat) {
        var cells: [Cell] = []
        var x: CGFloat = 0
        for ch in pattern {
            switch ch {
            case "8":
                cells.append(Cell(kind: .digit, x: x))
                x += W + SP
            case ":":
                cells.append(Cell(kind: .colon, x: x))
                x += PUNCT
            default:
                cells.append(Cell(kind: .dot, x: x))
                x += PUNCT
            }
        }
        return (cells, x - SP + H * skew)
    }

    private static func hSeg(_ x1: CGFloat, _ x2: CGFloat, _ y: CGFloat) -> [CGPoint] {
        let h = T / 2
        return [CGPoint(x: x1, y: y), CGPoint(x: x1 + h, y: y - h), CGPoint(x: x2 - h, y: y - h),
                CGPoint(x: x2, y: y), CGPoint(x: x2 - h, y: y + h), CGPoint(x: x1 + h, y: y + h)]
    }

    private static func vSeg(_ x: CGFloat, _ y1: CGFloat, _ y2: CGFloat) -> [CGPoint] {
        let h = T / 2
        return [CGPoint(x: x, y: y1), CGPoint(x: x + h, y: y1 + h), CGPoint(x: x + h, y: y2 - h),
                CGPoint(x: x, y: y2), CGPoint(x: x - h, y: y2 - h), CGPoint(x: x - h, y: y1 + h)]
    }

    static func segments(at ox: CGFloat) -> [(name: Character, points: [CGPoint])] {
        let l = ox + T / 2, r = ox + W - T / 2
        let top = T / 2, mid = H / 2, bot = H - T / 2
        return [
            ("a", hSeg(l + G, r - G, top)),
            ("g", hSeg(l + G, r - G, mid)),
            ("d", hSeg(l + G, r - G, bot)),
            ("f", vSeg(l, top + G, mid - G)),
            ("b", vSeg(r, top + G, mid - G)),
            ("e", vSeg(l, mid + G, bot - G)),
            ("c", vSeg(r, mid + G, bot - G)),
        ]
    }

    static func squares(for cell: Cell) -> [[CGPoint]] {
        let s = T * 1.05
        let cx = cell.x + PUNCT / 2 - SP / 2 + 2
        let ys: [CGFloat] = cell.kind == .colon ? [H * 0.3, H * 0.7] : [H - s / 2]
        return ys.map { cy in
            [CGPoint(x: cx - s / 2, y: cy - s / 2), CGPoint(x: cx + s / 2, y: cy - s / 2),
             CGPoint(x: cx + s / 2, y: cy + s / 2), CGPoint(x: cx - s / 2, y: cy + s / 2)]
        }
    }

    /// Polygon → Path with the scoreboard lean applied (top leans right).
    static func path(_ points: [CGPoint]) -> Path {
        var p = Path()
        p.addLines(points.map { CGPoint(x: $0.x + (H - $0.y) * skew, y: $0.y) })
        p.closeSubpath()
        return p
    }
}

/// Fills its frame with the largest seven-segment rendering that fits.
struct SevenSegmentView: View {
    let text: String
    let tenthsMode: Bool
    let color: Color
    var ghostOpacity: Double = 0.07
    /// Overrides the layout, e.g. "8" for the single period digit.
    var pattern: String? = nil

    var body: some View {
        Canvas { ctx, size in
            let (cells, width) = SegmentGeometry.layout(pattern ?? (tenthsMode ? "88.8" : "88:88"))
            let height = SegmentGeometry.H
            let scale = min(size.width / width, size.height / height)
            let ox = (size.width - width * scale) / 2
            let oy = (size.height - height * scale) / 2
            let transform = CGAffineTransform(translationX: ox, y: oy).scaledBy(x: scale, y: scale)

            let digitCount = cells.filter { $0.kind == .digit }.count
            let digits = Array(text.filter { $0.isNumber })
            let padded: [Character] = Array(repeating: " ", count: max(0, digitCount - digits.count)) + digits
            let lit = GraphicsContext.Shading.color(color)
            let ghost = GraphicsContext.Shading.color(color.opacity(ghostOpacity))

            var index = 0
            for cell in cells {
                if cell.kind == .digit {
                    let ch: Character = index < padded.count ? padded[index] : " "
                    index += 1
                    let on = SegmentGeometry.digits[ch] ?? []
                    for seg in SegmentGeometry.segments(at: cell.x) {
                        ctx.fill(SegmentGeometry.path(seg.points).applying(transform),
                                 with: on.contains(seg.name) ? lit : ghost)
                    }
                } else {
                    for square in SegmentGeometry.squares(for: cell) {
                        ctx.fill(SegmentGeometry.path(square).applying(transform), with: lit)
                    }
                }
            }
        }
        .accessibilityElement()
        .accessibilityLabel(text)
    }
}

#Preview {
    SevenSegmentView(text: "12:00", tenthsMode: false, color: .red)
        .background(.black)
}
