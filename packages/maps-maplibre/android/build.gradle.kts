// The Android side of @nativue/maps-maplibre, added to the app by nativue.settings.gradle.kts.
plugins {
    id("com.android.library")
}

android {
    namespace = "dev.nativue.maps.maplibre"
    compileSdk = 37

    defaultConfig {
        minSdk = 24
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(project(":nativue"))
    implementation(project(":nativue-maps"))
    // OpenGL ES: runs on every device and emulator, at half the size of the build with Vulkan too.
    implementation("org.maplibre.gl:android-sdk-opengl:13.8.0")
}
