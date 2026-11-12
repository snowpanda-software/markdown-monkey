import javax.inject.Inject

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "ca.snowpanda.markdownmonkey"
    compileSdk = 35

    defaultConfig {
        applicationId = "ca.snowpanda.markdownmonkey"
        minSdk = 26
        targetSdk = 35
        // The release workflow passes -PversionCode / -PversionName from the git tag.
        versionCode = (findProperty("versionCode") as String?)?.toInt() ?: 1
        versionName = (findProperty("versionName") as String?) ?: "0.1.0"
    }

    // Release signing comes from environment variables, so the keystore and its
    // passwords never live in the repository. Without them the release APK is
    // built unsigned. See README.md, "Release builds".
    val releaseKeystore = System.getenv("ANDROID_KEYSTORE_FILE")?.takeIf { it.isNotBlank() }
    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = file(releaseKeystore)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            if (releaseKeystore != null) signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
}

// The editor page is the extension's Tiptap editor, bundled from ../webview and
// web/ by esbuild. Needs Node.js; the task runs `npm ci` in the repository root
// itself when node_modules is missing or older than package-lock.json.
abstract class BuildEditorAssets @Inject constructor(private val execOps: ExecOperations) : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val sources: ConfigurableFileCollection

    @get:Internal
    abstract val repoRoot: DirectoryProperty

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun bundle() {
        val npm = if (System.getProperty("os.name").startsWith("Windows")) "npm.cmd" else "npm"
        val root = repoRoot.get().asFile
        val out = outputDir.get().dir("editor").asFile
        // npm writes node_modules/.package-lock.json on every install, so it is
        // missing on a fresh clone and older than package-lock.json after a pull
        // that changed dependencies.
        val installed = root.resolve("node_modules/.package-lock.json")
        val lockfile = root.resolve("package-lock.json")
        if (!installed.exists() || installed.lastModified() < lockfile.lastModified()) {
            logger.lifecycle("Installing the editor's JavaScript dependencies (npm ci)")
            execOps.exec {
                workingDir = root
                commandLine(npm, "ci")
            }
        }
        execOps.exec {
            workingDir = root
            commandLine(npm, "run", "build:android-web", "--", out.absolutePath)
        }
    }
}

val buildEditorAssets = tasks.register<BuildEditorAssets>("buildEditorAssets") {
    description = "Bundles the shared markdown editor into the app's assets."
    val root = rootDir.parentFile
    repoRoot.set(root)
    sources.from(root.resolve("webview"), rootDir.resolve("web"), root.resolve("package-lock.json"))
    outputDir.set(layout.buildDirectory.dir("generated/editorAssets"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(buildEditorAssets, BuildEditorAssets::outputDir)
    }
}
