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
        versionCode = 1
        versionName = "1.0"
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
        unitTests.all {
            it.testLogging {
                events("passed", "skipped", "failed")
            }
        }
    }
}

dependencies {
    // QR code generation for the host screen (pure Java, no Android deps).
    implementation("com.google.zxing:core:3.5.3")

    // The core/server packages are plain Kotlin/JVM and are unit tested on the JVM.
    testImplementation("junit:junit:4.13.2")
}
