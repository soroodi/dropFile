plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.dropfile.host"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.dropfile.host"
        minSdk = 26
        targetSdk = 35
        versionCode = 6
        versionName = "1.0.5"
    }

    // Two installable builds from the same code base:
    //  - phone: the regular dropFile Host app (applicationId app.dropfile.host)
    //  - tv:    Android TV edition (app.dropfile.host.tv) with a Leanback launcher
    //           entry, a TV banner, landscape orientation and the 10-foot web UI.
    flavorDimensions += "form"
    productFlavors {
        create("phone") {
            dimension = "form"
            resValue("bool", "is_tv_build", "false")
        }
        create("tv") {
            dimension = "form"
            applicationIdSuffix = ".tv"
            versionNameSuffix = "-tv"
            resValue("bool", "is_tv_build", "true")
        }
    }

    // A pinned debug keystore (standard debug credentials) so every CI build
    // has the same signature and newer APKs install over older ones in place.
    // This is a throwaway debug key only — never use it for a release build.
    signingConfigs {
        getByName("debug") {
            storeFile = rootProject.file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    // The web app lives at the repository root (public/) and is bundled as-is
    // under assets/ so the embedded server can serve it from the APK.
    sourceSets["main"].assets.srcDirs("../../public")

    testOptions {
        unitTests {
            // Required by Robolectric to launch the real Activity/Service on several API levels.
            isIncludeAndroidResources = true
            all {
                it.testLogging {
                    events("passed", "skipped", "failed")
                }
            }
        }
    }
}

dependencies {
    // QR code generation for the host screen (pure Java, no Android deps).
    implementation("com.google.zxing:core:3.5.3")

    // The core/server packages are plain Kotlin/JVM and are unit tested on the JVM.
    testImplementation("junit:junit:4.13.2")
    // Launches MainActivity/HostService on simulated Android 13 and 15 devices.
    testImplementation("org.robolectric:robolectric:4.18.1")
}
