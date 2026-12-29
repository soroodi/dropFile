// dropFile Host (Android) — foreground service that keeps the embedded server
// alive while the app is in the background (mirrors the "Web Share" phone-as-host
// keep-alive idea referenced from LocalSend). The notification has a "Stop
// hosting" action that shuts the server down.

package app.dropfile.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.IBinder

class HostService : Service() {
    companion object {
        const val ACTION_START = "app.dropfile.host.action.START"
        const val ACTION_STOP = "app.dropfile.host.action.STOP"
        private const val CHANNEL_ID = "dropfile_host"
        private const val NOTIFICATION_ID = 1001
        private const val REQUEST_OPEN = 1
        private const val REQUEST_STOP = 2

        /** Starts (or keeps) hosting through the foreground service. */
        fun start(context: Context) {
            val intent = Intent(context, HostService::class.java).setAction(ACTION_START)
            context.startForegroundService(intent)
        }

        /** Stops hosting and removes the foreground notification for good. */
        fun stop(context: Context) {
            val intent = Intent(context, HostService::class.java).setAction(ACTION_STOP)
            try {
                // The same path as the notification's "Stop hosting" button, so the
                // notification is removed explicitly instead of relying on the OEM.
                context.startService(intent)
            } catch (_: Throwable) {
                try {
                    context.stopService(Intent(context, HostService::class.java))
                } catch (_: Throwable) {
                }
                try {
                    context.getSystemService(NotificationManager::class.java)?.cancel(NOTIFICATION_ID)
                } catch (_: Throwable) {
                }
            }
        }
    }

    private val controller: HostController
        get() = (application as DropFileApplication).hostController
    private lateinit var notificationManager: NotificationManager

    override fun onCreate() {
        super.onCreate()
        notificationManager = getSystemService(NotificationManager::class.java)
        createChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                controller.setServiceListener(null)
                controller.stop()
                removeForegroundNotification()
                stopSelf()
                return START_NOT_STICKY
            }
            else -> {
                val notification = try {
                    buildNotification()
                } catch (_: Throwable) {
                    null
                }
                if (notification != null) {
                    try {
                        startForeground(NOTIFICATION_ID, notification)
                        controller.setServiceListener { updateNotification() }
                    } catch (_: Throwable) {
                        // The ROM refused the foreground notification; stop the service
                        // quietly so the visible app can still host in the foreground.
                        controller.setServiceListener(null)
                        stopSelf()
                    }
                } else {
                    controller.setServiceListener(null)
                    stopSelf()
                }
                controller.ensureStarted()
            }
        }
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        // Android 15+ limits dataSync foreground services (6 hours per day).
        controller.setServiceListener(null)
        controller.stop()
        removeForegroundNotification()
        stopSelf()
    }

    override fun onDestroy() {
        controller.setServiceListener(null)
        controller.stop()
        removeForegroundNotification()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    /** Leaves foreground mode and cancels the ongoing notification explicitly. */
    private fun removeForegroundNotification() {
        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } catch (_: Throwable) {
        }
        try {
            if (::notificationManager.isInitialized) notificationManager.cancel(NOTIFICATION_ID)
        } catch (_: Throwable) {
        }
    }

    private fun createChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.notification_channel_name),
            NotificationManager.IMPORTANCE_LOW
        )
        channel.description = getString(R.string.notification_channel_description)
        channel.setShowBadge(false)
        notificationManager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = PendingIntent.getActivity(
            this,
            REQUEST_OPEN,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = Intent(this, HostService::class.java).setAction(ACTION_STOP)
        val stopPending = PendingIntent.getService(
            this,
            REQUEST_STOP,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val port = controller.port
        val text = if (port > 0) {
            getString(R.string.notification_text_port, port)
        } else {
            getString(R.string.notification_text)
        }
        val stopAction = Notification.Action.Builder(
            Icon.createWithResource(this, R.drawable.ic_stat_host),
            getString(R.string.notification_stop),
            stopPending
        ).build()
        return Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_host)
            .setContentTitle(getString(R.string.notification_title))
            .setContentText(text)
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_SERVICE)
            .addAction(stopAction)
            .build()
    }

    private fun updateNotification() {
        try {
            notificationManager.notify(NOTIFICATION_ID, buildNotification())
        } catch (_: Exception) {
        }
    }
}
