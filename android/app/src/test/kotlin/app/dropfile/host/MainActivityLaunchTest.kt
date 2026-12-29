package app.dropfile.host

import java.net.HttpURLConnection
import java.net.URI
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/**
 * Launches the real Android app components on simulated API 33 (Android 13, the
 * reported Samsung One UI 5.1 device) and API 35 (Android 15) devices.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33, 35])
class MainActivityLaunchTest {

    @Test
    fun activityRunsItsLifecycleWithoutCrashing() {
        val activityController = Robolectric.buildActivity(MainActivity::class.java).setup()
        val activity = activityController.get()
        assertNotNull(activity)
        val app = RuntimeEnvironment.getApplication() as DropFileApplication
        assertNotNull(app.hostController)
        assertNotNull(activity.window.decorView)
        activityController.pause().stop().destroy()
    }

    @Test
    fun foregroundServiceStartsTheEmbeddedServer() {
        val serviceController = Robolectric.buildService(HostService::class.java).create().startCommand(0, 1)
        val app = RuntimeEnvironment.getApplication() as DropFileApplication
        val host = app.hostController

        val deadline = System.currentTimeMillis() + 15_000
        while (host.phase != HostController.Phase.RUNNING && System.currentTimeMillis() < deadline) {
            ShadowLooper.idleMainLooper()
            Thread.sleep(25)
        }
        assertTrue(
            "Host did not reach RUNNING (phase=${host.phase}, error=${host.errorMessage})",
            host.phase == HostController.Phase.RUNNING
        )
        val url = host.webUrl
        assertNotNull(url)
        assertTrue(url!!.startsWith("http://127.0.0.1:") && url.endsWith("/send"))

        val connection = URI("http://127.0.0.1:${host.port}/api/health").toURL().openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 5_000
            connection.readTimeout = 5_000
            assertTrue("health status", connection.responseCode == 200)
            assertTrue(connection.inputStream.bufferedReader().use { it.readText() }.contains("\"ok\":true"))
        } finally {
            connection.disconnect()
        }

        serviceController.destroy()
    }
}
