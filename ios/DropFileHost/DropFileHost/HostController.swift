// dropFile Host — owns the embedded server lifecycle and publishes state to
// SwiftUI. The server only runs while the app is in the foreground (iOS
// suspends apps in the background); the screen is kept awake while hosting.

import Foundation
import SwiftUI
import Combine
import UIKit

final class HostController: ObservableObject {
    enum Phase: Equatable {
        case starting
        case running
        case failed(String)
    }

    @Published var phase: Phase = .starting
    @Published var webURL: URL?
    @Published var port: UInt16 = 0
    @Published var addresses: [DropFileAddress] = []
    @Published var loadError: String?
    @Published var reloadToken = 0

    private var engine: DropFileEngine?
    private var server: DropFileHTTPServer?
    private var isStarting = false
    private var addressTimer: Timer?

    func start() {
        if isStarting || phase == .running { return }
        isStarting = true
        phase = .starting
        loadError = nil

        guard let webRoot = Bundle.main.resourceURL?.appendingPathComponent("public"),
              FileManager.default.fileExists(atPath: webRoot.appendingPathComponent("index.html").path) else {
            isStarting = false
            phase = .failed("Web assets (public/) were not found in the app bundle.")
            return
        }

        let fm = FileManager.default
        let support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let uploads = support.appendingPathComponent("dropFile/uploads", isDirectory: true)
        // Rooms live in memory only, so remove leftovers from a previous run.
        if let entries = try? fm.contentsOfDirectory(at: uploads, includingPropertiesForKeys: nil) {
            for entry in entries {
                try? fm.removeItem(at: entry)
            }
        }
        try? fm.createDirectory(at: uploads, withIntermediateDirectories: true, attributes: nil)
        var uploadsURL = uploads
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? uploadsURL.setResourceValues(values)

        let storeConfig = DropFileStoreConfig(uploadsDir: uploads)
        let engineConfig = DropFileEngineConfig(webRoot: webRoot, port: 3000, addresses: [], store: storeConfig)
        let engine = DropFileEngine(config: engineConfig) { joinUrl in
            QRCodeGenerator.dataURL(for: joinUrl) ?? ""
        }
        self.engine = engine

        let server = DropFileHTTPServer(engine: engine)
        self.server = server
        server.onReady = { [weak self] port in
            DispatchQueue.main.async {
                self?.handleReady(port: port)
            }
        }
        server.onError = { [weak self] message in
            DispatchQueue.main.async {
                self?.isStarting = false
                self?.phase = .failed(message)
            }
        }
        server.start(preferredPort: 3000)
    }

    private func handleReady(port: UInt16) {
        isStarting = false
        self.port = port
        refreshAddresses()
        self.webURL = URL(string: "http://127.0.0.1:\(port)/send")
        self.phase = .running
        UIApplication.shared.isIdleTimerDisabled = true

        // Keep the LAN addresses fresh (Wi-Fi / Personal Hotspot can be turned
        // on after the app started).
        addressTimer?.invalidate()
        addressTimer = Timer.scheduledTimer(withTimeInterval: 3.0, repeats: true) { [weak self] _ in
            self?.refreshAddresses()
        }
    }

    private func refreshAddresses() {
        guard let engine = engine else { return }
        let currentPort = port == 0 ? 3000 : port
        let found = DropFileNetworkInfo.addresses(port: currentPort)
        engine.updateNetwork(port: Int(currentPort), addresses: found)
        if found.map({ $0.url }) != addresses.map({ $0.url }) {
            addresses = found
        }
    }

    func didBecomeActive() {
        if case .failed = phase {
            retryStart()
            return
        }
        if phase == .running {
            UIApplication.shared.isIdleTimerDisabled = true
            refreshAddresses()
        }
    }

    func didEnterBackground() {
        UIApplication.shared.isIdleTimerDisabled = false
    }

    func retryLoad() {
        loadError = nil
        reloadToken += 1
    }

    func retryStart() {
        addressTimer?.invalidate()
        addressTimer = nil
        server?.stop()
        server = nil
        engine = nil
        isStarting = false
        start()
    }
}
