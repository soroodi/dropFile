// dropFile Host (Android) — owns the embedded server lifecycle. Unlike iOS
// (which suspends apps in the background), Android keeps hosting through a
// foreground service; this controller is shared by MainActivity and HostService.

package app.dropfile.host

import android.app.Application
import android.content.res.AssetManager
import android.os.Handler
import android.os.Looper
import app.dropfile.host.core.Engine
import app.dropfile.host.core.EngineConfig
import app.dropfile.host.core.StoreConfig
import app.dropfile.host.core.WebRoot
import app.dropfile.host.server.HttpServer
import app.dropfile.host.server.NetworkInfo
import java.io.File
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

/** Serves the bundled `public/` assets from the APK's AssetManager. */
class AssetWebRoot(private val assets: AssetManager) : WebRoot {
    override fun read(relativePath: String): ByteArray? {
        if (relativePath.isEmpty() || relativePath.contains("..") || relativePath.contains('\u0000')) return null
        return try {
            assets.open(relativePath, AssetManager.ACCESS_STREAMING).use { it.readBytes() }
        } catch (e: Exception) {
            null
        }
    }
}

class HostController(private val app: Application) {
    enum class Phase { STARTING, RUNNING, FAILED, STOPPED }

    interface Listener {
        fun onHostStateChanged()
    }

    @Volatile
    var phase: Phase = Phase.STARTING
        private set

    @Volatile
    var port: Int = 0
        private set

    @Volatile
    var webUrl: String? = null
        private set

    @Volatile
    var errorMessage: String? = null
        private set

    /** Incremented on every fresh server start; MainActivity clears WebView storage when it changes. */
    @Volatile
    var generation: Int = 0
        private set

    @Volatile
    var isStarting: Boolean = false
        private set

    private val main = Handler(Looper.getMainLooper())
    private val listeners = CopyOnWriteArraySet<Listener>()
    private val refreshExecutor = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "dropfile-addresses").apply { isDaemon = true }
    }
    private val stateLock = Any()
    private var startToken = 0
    private var engine: Engine? = null
    private var server: HttpServer? = null
    private var serviceListener: (() -> Unit)? = null
    private var refreshScheduled = false

    private val refreshRunnable = object : Runnable {
        override fun run() {
            if (!refreshScheduled) return
            refreshAddresses()
            main.postDelayed(this, 3000L)
        }
    }

    fun addListener(listener: Listener) {
        listeners.add(listener)
        if (Looper.myLooper() == Looper.getMainLooper()) {
            listener.onHostStateChanged()
        } else {
            main.post { listener.onHostStateChanged() }
        }
    }

    fun removeListener(listener: Listener) {
        listeners.remove(listener)
    }

    fun setServiceListener(listener: (() -> Unit)?) {
        serviceListener = listener
    }

    private fun notifyListeners() {
        main.post {
            for (listener in listeners) {
                try {
                    listener.onHostStateChanged()
                } catch (_: Exception) {
                }
            }
            try {
                serviceListener?.invoke()
            } catch (_: Exception) {
            }
        }
    }

    /** Starts the embedded server unless it is already starting or running. Main thread only. */
    fun ensureStarted() {
        val token: Int
        synchronized(stateLock) {
            if (isStarting || phase == Phase.RUNNING) return
            isStarting = true
            startToken += 1
            token = startToken
            generation = token
        }
        phase = Phase.STARTING
        errorMessage = null
        notifyListeners()

        Thread({
            try {
                val baseDir = File(app.filesDir, "dropFile")
                val uploadsDir = File(baseDir, "uploads")
                val tempDir = File(baseDir, "tmp")
                // Rooms live in memory only, so remove leftovers from a previous run.
                cleanDirectory(uploadsDir)
                cleanDirectory(tempDir)
                if (!uploadsDir.exists()) uploadsDir.mkdirs()
                if (!tempDir.exists()) tempDir.mkdirs()

                val storeConfig = StoreConfig(uploadsDir = uploadsDir, tempDir = tempDir)
                val config = EngineConfig(
                    webRoot = AssetWebRoot(app.assets),
                    port = 3000,
                    addresses = emptyList(),
                    store = storeConfig
                )
                val newEngine = Engine(config) { joinUrl -> QRCodeGenerator.dataUrl(joinUrl) ?: "" }
                val newServer = HttpServer(newEngine, tempDir, preferredPort = 3000)
                newServer.onReady = { boundPort -> main.post { handleReady(token, boundPort) } }
                newServer.onError = { message -> main.post { handleError(token, message) } }

                val stillCurrent = synchronized(stateLock) {
                    if (token != startToken) {
                        false
                    } else {
                        engine = newEngine
                        server = newServer
                        true
                    }
                }
                if (!stillCurrent) {
                    try {
                        newEngine.shutdown()
                    } catch (_: Exception) {
                    }
                    return@Thread
                }
                newServer.start()
            } catch (e: Exception) {
                main.post { handleError(token, e.message ?: "Could not start the host.") }
            }
        }, "dropfile-start").start()
    }

    private fun handleReady(token: Int, boundPort: Int) {
        val current = synchronized(stateLock) {
            if (token != startToken) {
                false
            } else {
                isStarting = false
                port = boundPort
                true
            }
        }
        if (!current) return
        refreshAddresses()
        webUrl = "http://127.0.0.1:$boundPort/send"
        phase = Phase.RUNNING
        scheduleRefresh()
        notifyListeners()
    }

    private fun handleError(token: Int, message: String) {
        synchronized(stateLock) {
            if (token != startToken) return
            isStarting = false
        }
        phase = Phase.FAILED
        errorMessage = message
        cancelRefresh()
        notifyListeners()
    }

    /** Restarts the server after a failure. Main thread only. */
    fun retryStart() {
        val oldServer: HttpServer?
        val oldEngine: Engine?
        synchronized(stateLock) {
            startToken += 1
            isStarting = false
            oldServer = server
            oldEngine = engine
            server = null
            engine = null
            port = 0
            webUrl = null
        }
        cancelRefresh()
        if (oldServer != null || oldEngine != null) {
            Thread({
                try {
                    oldServer?.stop()
                } catch (_: Exception) {
                }
                try {
                    oldEngine?.shutdown()
                } catch (_: Exception) {
                }
            }, "dropfile-retry-stop").start()
        }
        phase = Phase.STARTING
        errorMessage = null
        ensureStarted()
    }

    /** Stops the embedded server (hosting stopped from the notification or service teardown). */
    fun stop() {
        val oldServer: HttpServer?
        val oldEngine: Engine?
        synchronized(stateLock) {
            startToken += 1
            isStarting = false
            oldServer = server
            oldEngine = engine
            server = null
            engine = null
            port = 0
            webUrl = null
        }
        cancelRefresh()
        phase = Phase.STOPPED
        errorMessage = null
        if (oldServer != null || oldEngine != null) {
            Thread({
                try {
                    oldServer?.stop()
                } catch (_: Exception) {
                }
                try {
                    oldEngine?.shutdown()
                } catch (_: Exception) {
                }
            }, "dropfile-stop").start()
        }
        notifyListeners()
    }

    private fun scheduleRefresh() {
        if (refreshScheduled) return
        refreshScheduled = true
        main.postDelayed(refreshRunnable, 0L)
    }

    private fun cancelRefresh() {
        refreshScheduled = false
        main.removeCallbacks(refreshRunnable)
    }

    /** Re-enumerates LAN addresses (Wi-Fi / hotspot can change while hosting). */
    fun refreshAddresses() {
        val currentEngine: Engine?
        val currentPort: Int
        synchronized(stateLock) {
            currentEngine = engine
            currentPort = port
        }
        if (currentEngine == null || currentPort == 0) return
        refreshExecutor.execute {
            try {
                val found = NetworkInfo.addresses(currentPort)
                val stillActive = synchronized(stateLock) { engine === currentEngine }
                if (stillActive) currentEngine.updateNetwork(currentPort, found)
            } catch (_: Exception) {
            }
        }
    }

    private fun cleanDirectory(dir: File) {
        try {
            dir.listFiles()?.forEach { it.deleteRecursively() }
        } catch (_: Exception) {
        }
    }
}
