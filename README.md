# Control Room

A native Windows creator studio switcher and audio mixer, built in Kotlin with
Jetpack Compose (Compose Multiplatform Desktop), Material 3, and MVVM
(`StudioViewModel` + `StateFlow`).

## Run it

Requires JDK 17 or newer (e.g. [Temurin 21](https://adoptium.net)).

```powershell
.\gradlew.bat run                 # launch the app
.\gradlew.bat test                # unit tests + UI screenshots in build\screenshots
.\gradlew.bat packageMsi          # installer -> build\compose\binaries\main\msi
.\gradlew.bat packageExe          # installer -> build\compose\binaries\main\exe
```

Installers must be built on Windows. The `Windows build` GitHub Action builds
them on every push and uploads them as workflow artifacts.

## What's real

| Feature | How it works |
| --- | --- |
| Audio meters | Live capture from every Windows recording device (Java Sound), peak dB with hold |
| Solo / Mute / Voice Boost / Peak Guard / Limiter | Applied to the actual samples (+6 dB boost, 4:1 soft guard above -6 dB, hard ceiling at -1 dB) |
| Monitor My Voice | Plays the soloed (or first live) mic to your default output. Use wired headphones |
| Record / Stop | Timer, take counter, and a WAV of the primary mic saved to `Videos\Control Room` |
| Keep • Retake • + AI | Keep advances the take, Retake deletes the file, + AI keeps it and writes an "AI edit" note next to it |
| SSD Ready | Turns saving takes on/off and warns when less than 5 GB is free |
| Cameras | USB cameras are detected by name (`Get-PnpDevice`). The Program view is a layout preview, not live video |
| Phone Cam | Adds Phone Cam and Phone Mic inputs in a "waiting for phone" state. No phone pairing yet |
| Scenes, transitions, Look, Overlays | Fully interactive. Custom scenes are remembered between launches |

## Device access

On first launch, Control Room asks before opening any mics. If you choose
**Not Now**, or no mic is plugged in, the strips show clearly labelled demo levels.
If Windows privacy settings block desktop apps from the mic, Windows sends silence.
The app detects this and offers a button to open **Settings > Privacy > Microphone**.

## Layouts

* **1200 dp and wider**: Scenes | tab content (Audio by default) | Quick Look.
* **760 to 1200 dp** (half-screen snap): two columns.
* **Narrower** (phone-sized windows): one scrolling column, and the top bar and transport wrap.

All pills wrap to new lines instead of truncating their labels.

## Keyboard shortcuts

`Ctrl+R` record/stop · `Ctrl+1..4` scenes · `Ctrl+T` Cut/Fade · `Ctrl+M` monitor · `Ctrl+F1..F4` tabs
