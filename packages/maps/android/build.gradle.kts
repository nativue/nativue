// The Android side of @nativue/maps, added to the app by nativue.settings.gradle.kts. Map providers
// (@nativue/maps-maplibre) depend on it, for MapProvider.
plugins {
    id("com.android.library")
}

android {
    namespace = "dev.nativue.maps"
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
}
