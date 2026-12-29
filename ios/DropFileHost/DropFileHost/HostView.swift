// dropFile Host — SwiftUI root view: shows the locally hosted DropFile web app
// full screen, with native loading / error overlays.

import SwiftUI

struct HostView: View {
    @StateObject private var host = HostController()
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.colorScheme) private var colorScheme

    private var backdrop: Color {
        colorScheme == .dark
            ? Color(red: 0.027, green: 0.071, blue: 0.129)
            : Color(red: 0.953, green: 0.969, blue: 0.996)
    }

    var body: some View {
        ZStack {
            backdrop.ignoresSafeArea()
            content
        }
        .onAppear { host.start() }
        .onChange(of: scenePhase) { phase in
            if phase == .active {
                host.didBecomeActive()
            } else if phase == .background {
                host.didEnterBackground()
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch host.phase {
        case .starting:
            VStack(spacing: 14) {
                ProgressView()
                Text("در حال آماده‌سازی میزبان dropFile…")
                    .font(.callout)
                    .foregroundColor(.secondary)
                Text("Preparing the dropFile host…")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
            .padding(24)
        case .running:
            if let url = host.webURL {
                ZStack {
                    WebView(url: url, reloadToken: host.reloadToken, loadError: $host.loadError)
                    if let message = host.loadError {
                        errorOverlay(message)
                    }
                }
            }
        case .failed(let message):
            failureView(message)
        }
    }

    private func errorOverlay(_ message: String) -> some View {
        VStack(spacing: 12) {
            Image(systemName: "wifi.exclamationmark")
                .font(.system(size: 34, weight: .semibold))
                .foregroundColor(.orange)
            Text("بارگذاری صفحه ممکن نشد")
                .font(.headline)
            Text("Could not load the hosted page")
                .font(.subheadline)
                .foregroundColor(.secondary)
            Text(message)
                .font(.caption)
                .foregroundColor(.secondary)
                .multilineTextAlignment(.center)
            Button {
                host.retryLoad()
            } label: {
                Text("تلاش دوباره / Retry")
                    .fontWeight(.semibold)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 10)
            }
            .buttonStyle(.borderedProminent)
        }
        .padding(24)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .padding(24)
    }

    private func failureView(_ message: String) -> some View {
        VStack(spacing: 14) {
            Image(systemName: "exclamationmark.triangle")
                .font(.system(size: 38, weight: .semibold))
                .foregroundColor(.orange)
            Text("راه‌اندازی میزبان ممکن نشد")
                .font(.headline)
            Text("Could not start the local server")
                .font(.subheadline)
                .foregroundColor(.secondary)
            Text(message)
                .font(.caption)
                .foregroundColor(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 24)
            Button {
                host.retryStart()
            } label: {
                Text("تلاش دوباره / Try again")
                    .fontWeight(.semibold)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 10)
            }
            .buttonStyle(.borderedProminent)
        }
        .padding(24)
    }
}
