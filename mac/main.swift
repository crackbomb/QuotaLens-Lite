import AppKit

let app = NSApplication.shared
let lens = LensApp()
app.setActivationPolicy(.regular)
app.delegate = lens
#if LENS_SMOKE
startSmokeTest(lens)
#endif
app.run()
