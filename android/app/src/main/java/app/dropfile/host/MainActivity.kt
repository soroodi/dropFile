// dropFile Host (Android) — single-activity host screen. The activity embeds a
// WebView pointed at the locally running server (http://127.0.0.1:<port>/send)
// and shows the same bilingual web UI as the browser version; hosting itself
// continues in HostService when the app goes to the background.

package app.dropfile.host

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.DownloadListener
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity(), HostController.Listener {
    private val controller: HostController by lazy {
        (application as DropFileApplication).hostController
    }

    // True for the Android TV build and whenever running on a television/box.
    private val isTv: Boolean by lazy {
        resources.getBoolean(R.bool.is_tv_build) ||
            packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK) ||
            packageManager.hasSystemFeature("android.hardware.type.television")
    }

    private lateinit var root: FrameLayout
    private lateinit var webView: WebView
    private lateinit var loadingOverlay: FrameLayout
    private lateinit var loadingLabel: TextView
    private lateinit var messageOverlay: FrameLayout
    private lateinit var messageTitle: TextView
    private lateinit var messageBody: TextView
    private lateinit var messageButton: Button

    private var loadedGeneration = -1
    private var pageLoaded = false
    private var loadErrorText: String? = null
    private var resumed = false
    private var messageAction: (() -> Unit)? = null
    private var fatal = false

    // Pending WebView callbacks.
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermission: PendingPermission? = null
    private val popupRefs = ArrayList<WebView>()

    private class PendingPermission(val request: PermissionRequest, val resources: Array<String>)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        try {
            setupWindow()
            if (!buildViews()) return
        } catch (t: Throwable) {
            showFatalError(t)
            return
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            try {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFICATIONS)
            } catch (_: Throwable) {
            }
        }
    }

    // --- Window & layout -----------------------------------------------------

    @Suppress("DEPRECATION")
    private fun setupWindow() {
        val bg = getColor(R.color.window_bg)
        window.statusBarColor = bg
        window.navigationBarColor = bg
        if (Build.VERSION.SDK_INT >= 29) {
            window.isNavigationBarContrastEnforced = false
            window.isStatusBarContrastEnforced = false
        }
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
        } else {
            window.decorView.systemUiVisibility =
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

    private fun sp(value: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, value, resources.displayMetrics)

    private fun textView(text: String, sizeSp: Float, colorRes: Int, bold: Boolean = false): TextView {
        return TextView(this).apply {
            this.text = text
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
            setTextColor(getColor(colorRes))
            gravity = Gravity.CENTER
            if (bold) setTypeface(typeface, Typeface.BOLD)
        }
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun createWebView(): WebView {
        return WebView(this).apply {
            setBackgroundColor(getColor(R.color.window_bg))
            // Lets the web UI know it runs inside the host app (e.g. "Back to home"
            // on the ended screen returns to the app's first screen, /send). The TV
            // build adds a second token that switches the web UI to its 10-foot,
            // remote-control (D-pad) layout.
            val baseUa = settings.userAgentString + " DropFileHostApp/Android"
            settings.userAgentString = if (isTv) "$baseUa DropFileHostTV" else baseUa
            if (isTv) {
                isFocusable = true
                isFocusableInTouchMode = true
            }
            addJavascriptInterface(HostBridge(), "DropFileHost")
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.setSupportZoom(false)
            settings.builtInZoomControls = false
            settings.displayZoomControls = false
            settings.textZoom = 100
            settings.mediaPlaybackRequiresUserGesture = false
            settings.javaScriptCanOpenWindowsAutomatically = true
            settings.setSupportMultipleWindows(true)
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
                WebView.setWebContentsDebuggingEnabled(true)
            }
            webViewClient = AppWebViewClient()
            webChromeClient = AppChromeClient()
            setDownloadListener(DownloadListener { url, _, _, _, _ -> openExternally(url) })
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildViews(): Boolean {
        root = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.window_bg)) }

        // Some debloated or heavily customized ROMs have no working system WebView.
        // Creating one would throw; show instructions instead of crashing the app.
        webView = try {
            createWebView()
        } catch (t: Throwable) {
            showFatalError(getString(R.string.webview_unavailable), t)
            return false
        }
        root.addView(
            webView,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )

        // Loading overlay (shown while the server starts or the page loads).
        loadingOverlay = FrameLayout(this).apply {
            setBackgroundColor(getColor(R.color.window_bg))
            visibility = View.GONE
        }
        val loadingBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(24), dp(24), dp(24), dp(24))
        }
        val progress = ProgressBar(this).apply {
            isIndeterminate = true
        }
        loadingBox.addView(progress, LinearLayout.LayoutParams(dp(40), dp(40)))
        loadingLabel = textView(getString(R.string.status_starting), 15f, R.color.text_secondary).apply {
            setPadding(0, dp(16), 0, 0)
        }
        loadingBox.addView(loadingLabel, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        loadingOverlay.addView(
            loadingBox,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER)
        )
        root.addView(
            loadingOverlay,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )

        // Message overlay (start failure / hosting stopped / page load error).
        messageOverlay = FrameLayout(this).apply {
            setBackgroundResource(R.drawable.overlay_scrim)
            visibility = View.GONE
            isClickable = true
        }
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundResource(R.drawable.card_bg)
            setPadding(dp(24), dp(24), dp(24), dp(24))
        }
        messageTitle = textView("", 19f, R.color.text_primary, bold = true)
        card.addView(messageTitle, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        messageBody = textView("", 14f, R.color.text_secondary).apply {
            setPadding(0, dp(10), 0, 0)
            setLineSpacing(dp(3).toFloat(), 1f)
        }
        card.addView(messageBody, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        messageButton = Button(this).apply {
            isAllCaps = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(typeface, Typeface.BOLD)
            setPadding(dp(22), dp(10), dp(22), dp(10))
            setOnClickListener { messageAction?.invoke() }
        }
        val buttonParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        buttonParams.topMargin = dp(20)
        card.addView(messageButton, buttonParams)
        val cardParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        )
        cardParams.leftMargin = dp(24)
        cardParams.rightMargin = dp(24)
        messageOverlay.addView(card, cardParams)
        root.addView(
            messageOverlay,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )

        // Edge-to-edge insets (Android 15 enforces edge-to-edge for targetSdk 35).
        root.setOnApplyWindowInsetsListener { view, insets ->
            val left: Int
            val top: Int
            val right: Int
            val bottom: Int
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime()
                )
                left = bars.left
                top = bars.top
                right = bars.right
                bottom = bars.bottom
            } else {
                @Suppress("DEPRECATION")
                left = insets.systemWindowInsetLeft
                @Suppress("DEPRECATION")
                top = insets.systemWindowInsetTop
                @Suppress("DEPRECATION")
                right = insets.systemWindowInsetRight
                @Suppress("DEPRECATION")
                bottom = insets.systemWindowInsetBottom
            }
            view.setPadding(left, top, right, bottom)
            insets
        }
        setContentView(root)
        return true
    }

    /**
     * Last-resort screen: when the system WebView is missing/broken or the UI cannot be
     * built at all, show a readable message instead of letting the process crash.
     */
    private fun showFatalError(message: String, cause: Throwable?) {
        fatal = true
        try {
            val detail = cause?.let { (it.message ?: it.javaClass.simpleName).take(300) }
            val fullText = if (detail.isNullOrBlank()) message else message + "\n\n" + getString(R.string.fatal_detail, detail)
            val view = TextView(this).apply {
                setBackgroundColor(0xFF071221.toInt())
                setTextColor(0xFFEAF2FF.toInt())
                textSize = 16f
                gravity = Gravity.CENTER
                setPadding(dp(24), dp(48), dp(24), dp(48))
                text = fullText
                setTextIsSelectable(true)
            }
            setContentView(view)
        } catch (_: Throwable) {
        }
    }

    private fun showFatalError(cause: Throwable) {
        showFatalError(getString(R.string.fatal_title), cause)
    }

    // --- Lifecycle -----------------------------------------------------------

    override fun onStart() {
        super.onStart()
        if (fatal) return
        controller.addListener(this)
        // Starting the foreground service keeps the host alive in the background.
        try {
            HostService.start(this)
        } catch (_: Throwable) {
            // Some ROMs refuse a foreground-service start; keep hosting while the app is open.
            controller.ensureStarted()
        }
    }

    override fun onStop() {
        controller.removeListener(this)
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        if (fatal) return
        resumed = true
        if (controller.phase == HostController.Phase.RUNNING) controller.refreshAddresses()
        render()
    }

    override fun onPause() {
        resumed = false
        if (!fatal) applyKeepScreenOn()
        super.onPause()
    }

    override fun onDestroy() {
        controller.removeListener(this)
        if (!fatal) {
            for (popup in popupRefs.toList()) {
                try {
                    popup.destroy()
                } catch (_: Exception) {
                }
            }
            popupRefs.clear()
        }
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (fatal || !::webView.isInitialized) {
            finish()
            return
        }
        // Let the web app decide: close an open dialog, confirm closing the room,
        // or answer "exit" on the main screens (home / create-room setup). Going
        // through WebView history directly would land on the about:blank entry.
        try {
            webView.evaluateJavascript(BACK_JS) { raw ->
                val answer = raw?.trim()?.trim('"')
                if (answer != "handled") exitApp()
            }
        } catch (_: Throwable) {
            exitApp()
        }
    }

    /**
     * Android TV remote fallback: when the WebView does not turn the remote's
     * center/OK key into a click on the focused control, activate it from here.
     * (If the WebView already handled the key natively this method is not called.)
     */
    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (isTv && !fatal && ::webView.isInitialized && webView.hasFocus() &&
            (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER)
        ) {
            if (event == null || event.repeatCount == 0) {
                try {
                    webView.evaluateJavascript(TV_ACTIVATE_JS, null)
                } catch (_: Throwable) {
                }
            }
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    /** Closes the app from its main screen: stops hosting and removes the task. */
    private fun exitApp() {
        try {
            controller.stop()
        } catch (_: Throwable) {
        }
        try {
            HostService.stop(this)
        } catch (_: Throwable) {
        }
        finishAndRemoveTask()
    }

    private fun applyKeepScreenOn() {
        if (resumed && controller.phase == HostController.Phase.RUNNING) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    // --- Host state -> UI ----------------------------------------------------

    override fun onHostStateChanged() {
        if (fatal) return
        render()
    }

    private fun render() {
        applyKeepScreenOn()
        when (controller.phase) {
            HostController.Phase.STARTING -> {
                messageOverlay.visibility = View.GONE
                loadingLabel.text = getString(R.string.status_starting)
                loadingOverlay.visibility = View.VISIBLE
            }
            HostController.Phase.RUNNING -> {
                val url = controller.webUrl
                if (url != null && loadedGeneration != controller.generation) {
                    loadedGeneration = controller.generation
                    pageLoaded = false
                    loadErrorText = null
                    loadFresh(url)
                }
                val error = loadErrorText
                if (error != null) {
                    showMessage(
                        title = getString(R.string.status_load_error),
                        body = error,
                        button = getString(R.string.status_reload)
                    ) {
                        loadErrorText = null
                        pageLoaded = false
                        loadingLabel.text = getString(R.string.status_starting)
                        loadingOverlay.visibility = View.VISIBLE
                        messageOverlay.visibility = View.GONE
                        val target = controller.webUrl
                        if (target != null) webView.loadUrl(target) else webView.reload()
                    }
                } else {
                    messageOverlay.visibility = View.GONE
                    loadingOverlay.visibility = if (pageLoaded) View.GONE else View.VISIBLE
                }
            }
            HostController.Phase.FAILED -> {
                loadingOverlay.visibility = View.GONE
                showMessage(
                    title = getString(R.string.status_failed_title),
                    body = controller.errorMessage ?: getString(R.string.status_load_error),
                    button = getString(R.string.status_retry)
                ) {
                    controller.retryStart()
                }
            }
            HostController.Phase.STOPPED -> {
                loadingOverlay.visibility = View.GONE
                showMessage(
                    title = getString(R.string.status_stopped_title),
                    body = getString(R.string.status_stopped_text),
                    button = getString(R.string.status_start)
                ) {
                    hostStart()
                }
            }
        }
    }

    private fun hostStart() {
        try {
            HostService.start(this)
        } catch (_: Throwable) {
        }
        controller.ensureStarted()
    }

    private fun showMessage(title: String, body: String, button: String, action: () -> Unit) {
        messageTitle.text = title
        messageBody.text = body
        messageButton.text = button
        messageAction = action
        messageOverlay.visibility = View.VISIBLE
        // Keep the native fallback dialog reachable with a TV remote.
        try {
            messageButton.isFocusable = true
            messageButton.requestFocus()
        } catch (_: Throwable) {
        }
    }

    /** Clears stale web storage from a previous server run, then loads the host page. */
    private fun loadFresh(url: String) {
        val generation = controller.generation
        loadingLabel.text = getString(R.string.status_starting)
        loadingOverlay.visibility = View.VISIBLE
        webView.stopLoading()
        webView.loadUrl("about:blank")
        try {
            WebStorage.getInstance().deleteAllData()
        } catch (_: Exception) {
        }
        try {
            val cookies = CookieManager.getInstance()
            cookies.removeAllCookies(null)
            cookies.flush()
        } catch (_: Exception) {
        }
        webView.clearCache(true)
        // Give the storage clear a moment to settle before the page boots.
        webView.postDelayed({
            if (loadedGeneration == generation && controller.phase == HostController.Phase.RUNNING) {
                webView.loadUrl(url)
            }
        }, 150L)
    }

    // --- Navigation helpers --------------------------------------------------

    @Suppress("DEPRECATION")
    private fun currentPort(): Int = if (controller.port > 0) controller.port else 3000

    /** True when `uri` points at this app's own loopback server. */
    private fun isLocalServer(uri: Uri): Boolean {
        if (uri.scheme != "http") return false
        val host = uri.host ?: return false
        if (host != "127.0.0.1" && host != "localhost") return false
        return uri.port == currentPort()
    }

    /** Download and preview links are handed to the device browser / download manager. */
    private fun isFileLink(uri: Uri): Boolean {
        val path = uri.path ?: return false
        return path.endsWith("/download") || path.endsWith("/preview")
    }

    private fun openExternally(url: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, R.string.external_open_failed, Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
            Toast.makeText(this, R.string.external_open_failed, Toast.LENGTH_SHORT).show()
        }
    }

    /**
     * Decides what to do with a navigation request. Returns true when the
     * WebView must not load the URL itself.
     */
    private fun interceptNavigation(uri: Uri): Boolean {
        if (isLocalServer(uri)) {
            if (isFileLink(uri)) {
                openExternally(uri.toString())
                return true
            }
            return false
        }
        // Any other origin (http/https/blob/data links) opens outside the host.
        if (uri.scheme == "http" || uri.scheme == "https") {
            openExternally(uri.toString())
            return true
        }
        return false
    }

    // --- WebView clients -----------------------------------------------------

    private inner class AppWebViewClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            return interceptNavigation(request.url)
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
            super.onPageStarted(view, url, favicon)
            if (url == null || url == "about:blank") return
            pageLoaded = false
            loadErrorText = null
            render()
        }

        override fun onPageFinished(view: WebView, url: String?) {
            super.onPageFinished(view, url)
            if (url == null || url == "about:blank") return
            try {
                // Drop the about:blank entry used while (re)loading; back presses are
                // routed through window.__dropfileBack instead of WebView history.
                view.clearHistory()
            } catch (_: Throwable) {
            }
            if (loadErrorText != null) {
                // Keep a main-frame HTTP error visible instead of clearing it here.
                pageLoaded = false
                render()
                return
            }
            pageLoaded = true
            render()
            if (isTv) {
                try {
                    view.requestFocus()
                } catch (_: Throwable) {
                }
            }
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            super.onReceivedError(view, request, error)
            if (!request.isForMainFrame) return
            if (request.url.toString() == "about:blank") return
            val description = error.description?.toString() ?: getString(R.string.status_load_error)
            loadErrorText = "$description (${error.errorCode})"
            pageLoaded = false
            render()
        }

        override fun onReceivedHttpError(
            view: WebView,
            request: WebResourceRequest,
            errorResponse: WebResourceResponse
        ) {
            super.onReceivedHttpError(view, request, errorResponse)
            if (!request.isForMainFrame) return
            loadErrorText = "HTTP ${errorResponse.statusCode}"
            pageLoaded = false
            render()
        }
    }

    private inner class AppChromeClient : WebChromeClient() {
        override fun onShowFileChooser(
            webView: WebView,
            filePathCallback: ValueCallback<Array<Uri>>,
            fileChooserParams: FileChooserParams
        ): Boolean {
            fileChooserCallback?.onReceiveValue(null)
            fileChooserCallback = filePathCallback
            val multiple = fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE
            val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val accepted = fileChooserParams.acceptTypes
                ?.map { it.trim() }
                ?.filter { it.isNotEmpty() && it != "*/*" }
                ?: emptyList()
            if (accepted.isNotEmpty()) {
                intent.putExtra(Intent.EXTRA_MIME_TYPES, accepted.toTypedArray())
            }
            return try {
                startActivityForResult(
                    Intent.createChooser(intent, getString(R.string.file_chooser_title)),
                    REQUEST_FILE_CHOOSER
                )
                true
            } catch (e: Exception) {
                fileChooserCallback = null
                filePathCallback.onReceiveValue(null)
                false
            }
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            runOnUiThread {
                val origin = request.origin
                val allowedOrigin = origin != null &&
                    origin.scheme == "http" &&
                    origin.port == currentPort() &&
                    (origin.host == "127.0.0.1" || origin.host == "localhost")
                val resources = request.resources
                    ?.filter { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE }
                    ?.toTypedArray()
                    ?: emptyArray()
                if (!allowedOrigin || resources.isEmpty()) {
                    request.deny()
                    return@runOnUiThread
                }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(resources)
                    return@runOnUiThread
                }
                pendingPermission?.request?.deny()
                pendingPermission = PendingPermission(request, resources)
                requestPermissions(arrayOf(Manifest.permission.CAMERA), REQUEST_CAMERA_PERMISSION)
            }
        }

        override fun onCreateWindow(
            view: WebView,
            isDialog: Boolean,
            isUserGesture: Boolean,
            resultMsg: Message
        ): Boolean {
            val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
            val popup = WebView(this@MainActivity).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
            }
            popup.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(popupView: WebView, request: WebResourceRequest): Boolean {
                    val uri = request.url
                    popupRefs.remove(popupView)
                    popupView.post {
                        try {
                            popupView.destroy()
                        } catch (_: Exception) {
                        }
                    }
                    if (isLocalServer(uri) && !isFileLink(uri)) {
                        webView.loadUrl(uri.toString())
                    } else {
                        openExternally(uri.toString())
                    }
                    return true
                }
            }
            popupRefs.add(popup)
            transport.webView = popup
            resultMsg.sendToTarget()
            return true
        }
    }

    // --- Activity results ----------------------------------------------------

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQUEST_FILE_CHOOSER) return
        val callback = fileChooserCallback ?: return
        fileChooserCallback = null
        if (resultCode != RESULT_OK || data == null) {
            callback.onReceiveValue(null)
            return
        }
        val uris = ArrayList<Uri>()
        val clip = data.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) {
                clip.getItemAt(index)?.uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQUEST_CAMERA_PERMISSION) return
        val pending = pendingPermission ?: return
        pendingPermission = null
        val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
        try {
            if (granted) pending.request.grant(pending.resources) else pending.request.deny()
        } catch (_: Exception) {
        }
    }

    /**
     * Clipboard bridge used by the web UI (core.js copyText()). Copying through
     * the Android clipboard works on Android TV as well, where WebView clipboard
     * APIs are unreliable for clicks triggered by a remote-control key.
     */
    private inner class HostBridge {
        @JavascriptInterface
        fun copyText(value: String?): Boolean {
            val text = value ?: return false
            if (text.isEmpty()) return false
            return try {
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("dropFile", text))
                true
            } catch (_: Throwable) {
                false
            }
        }
    }

    companion object {
        private const val REQUEST_FILE_CHOOSER = 101
        private const val REQUEST_CAMERA_PERMISSION = 102
        private const val REQUEST_NOTIFICATIONS = 103
        private const val BACK_JS =
            "(function(){try{var r=(typeof window.__dropfileBack==='function')?String(window.__dropfileBack()):'exit';return r==='handled'?'handled':'exit';}catch(e){return 'exit';}})()"
        private const val TV_ACTIVATE_JS =
            "(function(){try{if(typeof window.__dropfileTvActivate==='function'&&window.__dropfileTvActivate())return true;var el=document.activeElement;if(!el||el===document.body)return false;var t=el.tagName;if(t==='TEXTAREA'||t==='SELECT')return false;if(t==='INPUT'&&!/^(button|submit|checkbox|radio|file|reset)$/i.test(el.type||'text'))return false;if(typeof el.click==='function'){el.click();return true;}return false;}catch(e){return false;}})()"
    }
}
