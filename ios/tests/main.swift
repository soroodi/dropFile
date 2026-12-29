// dropFile Host — platform-independent core tests entry point.
// Run with:  sh ios/tests/run-core-tests.sh   (macOS / Linux / Windows with Swift)

import Foundation

do {
    testHashing()
    testUtil()
    testMessages()
    testWebSocketAndSocketIO()
    try testMultipart()
    try testEngineRoom()
    try testEngineFiles()
} catch {
    failed += 1
    print("UNEXPECTED ERROR: \(error)")
}

print("\nDropFile core tests: \(passed) passed, \(failed) failed")
exit(failed == 0 ? 0 : 1)
