// dropFile Host — iOS app entry point.
// Runs the DropFile server inside the app and shows the hosted web UI in a
// WKWebView, so the iPhone itself is the room host and any other device can
// join from its browser over Wi-Fi or the iPhone's Personal Hotspot.

import SwiftUI

@main
struct DropFileHostApp: App {
    var body: some Scene {
        WindowGroup {
            HostView()
                .preferredColorScheme(nil)
        }
    }
}
