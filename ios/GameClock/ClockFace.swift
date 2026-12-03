import SwiftUI

/// The digits alone, shared by the device screen and the TV / external display.
/// With Reduce Motion on, the digits don't flash at 0.0 (the buzzer still sounds).
struct ClockFace: View {
    let model: ClockViewModel
    let colorHex: String

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var opacity: Double {
        if model.flashDim && !reduceMotion { return 0.08 }
        return model.isPaused ? 0.85 : 1
    }

    var body: some View {
        let color = Color(hex: colorHex)
        SevenSegmentView(text: model.display, tenthsMode: model.tenthsMode, color: color)
            .opacity(opacity)
            .shadow(color: color.opacity(0.5), radius: 6)
    }
}
