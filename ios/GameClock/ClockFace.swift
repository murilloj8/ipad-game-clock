import SwiftUI

/// The time plus the period digit under it, shared by the device screen and the TV /
/// external display. With Reduce Motion on, the digits don't flash at 0.0 (the buzzer still sounds).
struct ClockFace: View {
    let model: ClockViewModel
    let colorHex: String
    /// Tapping the period digit (device screen only).
    var onTapPeriod: (() -> Void)? = nil

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var opacity: Double {
        if model.flashDim && !reduceMotion { return 0.08 }
        return model.isPaused ? 0.85 : 1
    }

    var body: some View {
        let color = Color(hex: colorHex)
        GeometryReader { geo in
            // The period digit is about a quarter of the time's height, like a gym scoreboard.
            let periodHeight = min(geo.size.height * 0.2, geo.size.width * 0.16)
            // The time and the period stay together as one centered block.
            VStack(spacing: periodHeight * 0.3) {
                Spacer(minLength: 0)
                SevenSegmentView(text: model.display, tenthsMode: model.tenthsMode, color: color)
                    .aspectRatio(timeAspect, contentMode: .fit)
                    .opacity(opacity)
                period(color: color)
                    .frame(height: periodHeight)
                Spacer(minLength: 0)
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .shadow(color: color.opacity(0.5), radius: 6)
    }

    private var timeAspect: CGFloat {
        SegmentGeometry.layout(model.tenthsMode ? "88.8" : "88:88").width / SegmentGeometry.H
    }

    @ViewBuilder private func period(color: Color) -> some View {
        let digit = SevenSegmentView(text: "\(model.period)", tenthsMode: false, color: color, pattern: "8")
            .frame(width: 80)
            .accessibilityLabel("Period \(model.period)")
        if let onTapPeriod {
            digit
                .padding(.horizontal, 30)
                .contentShape(Rectangle())
                .onTapGesture(perform: onTapPeriod)
        } else {
            digit
        }
    }
}
