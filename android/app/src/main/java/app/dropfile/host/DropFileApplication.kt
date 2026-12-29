// dropFile Host (Android) — process-wide application object that owns the
// host controller shared between MainActivity and HostService.

package app.dropfile.host

import android.app.Application

class DropFileApplication : Application() {
    lateinit var hostController: HostController
        private set

    override fun onCreate() {
        super.onCreate()
        hostController = HostController(this)
    }
}
