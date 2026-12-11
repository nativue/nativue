// The Android side of @nativue/camera, added to the app by nativue.settings.gradle.kts.
plugins {
    id("com.android.library")
}

android {
    namespace = "dev.nativue.camera"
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
    // CameraX: its controller binds the preview, photos, video and frame analysis to the activity's lifecycle.
    implementation("androidx.camera:camera-camera2:1.7.0")
    implementation("androidx.camera:camera-lifecycle:1.7.0")
    implementation("androidx.camera:camera-view:1.7.0")
    implementation("androidx.camera:camera-video:1.7.0")
    // Barcodes: ML Kit's model ships in the app, so it scans offline and without Google Play services.
    implementation("androidx.camera:camera-mlkit-vision:1.7.0")
    implementation("com.google.mlkit:barcode-scanning:17.3.0")
}
