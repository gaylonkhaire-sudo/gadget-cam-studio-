plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

android {
    namespace = "com.gaylonsgadgets.studio"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.gaylonsgadgets.studio"
        minSdk = 29
        targetSdk = 35
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }
    // The signing key lives in GitHub secrets, never in this public repo. Same key every build = updates install over the old app.
    val ks = System.getenv("STUDIO_KEYSTORE")
    signingConfigs { if (!ks.isNullOrEmpty()) create("studio") { storeFile = file(ks); storePassword = System.getenv("STUDIO_KEY_PASS"); keyAlias = "studio"; keyPassword = System.getenv("STUDIO_KEY_PASS") } }
    buildTypes { release { isMinifyEnabled = false; signingConfig = signingConfigs.findByName("studio") ?: signingConfigs.getByName("debug") } }
    sourceSets["main"].assets.srcDirs("../../Editor")
    androidResources { noCompress += listOf("zip", "woff2") }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
dependencies { implementation("androidx.activity:activity-ktx:1.9.3"); implementation("androidx.core:core-ktx:1.15.0") }
