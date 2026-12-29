// Compiled only for the synthetic WebKit launch in test.sh.
import AppKit
import WebKit

@MainActor
func startSmokeTest(_ lens: LensApp) {
    let probe = """
        (() => {
            const state = document.body?.dataset.state;
            if (state !== 'ready') return state || 'loading';
            const label = document.querySelector('#amount')?.textContent || '';
            return label.includes('$') && label.includes('1.25') ? 'ok' : 'wrong total';
        })()
        """
    DispatchQueue.main.asyncAfter(deadline: .now() + 50) {
        print("WebKit test timed out")
        exit(1)
    }
    _ = Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { _ in
        DispatchQueue.main.async {
            lens.page?.evaluateJavaScript(probe) { value, _ in
                switch value as? String {
                case "ok":
                    print("WKWebView received synthetic token counts and showed the expected API estimate.")
                    exit(0)
                case "empty", "error":
                    print("Unexpected state for non-empty fixture")
                    exit(1)
                default:
                    break
                }
            }
        }
    }
}
