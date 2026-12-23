# Gadget Cam Studio 2

A simple multicam recorder for Windows, built for Gaylon's Gadgets.

- Record every camera at once, one file per camera
- Format presets per camera: shape (landscape, vertical, square, portrait), resolution (720p to 4K) and frame rate, limited to what each camera can do
- Mic presets, including SM7B Radio for a Lark Max 2, with a Bass control
- After every take, a review card: Keep or Record again (the take goes to the Recycle Bin)
- Takes list in the order you recorded them
- Dark and light mode, following Windows

## Install

Download the installer from the latest build (Actions tab, or Releases). Windows may say "Windows protected your PC": click More info, then Run anyway. Updates install on their own after that.

## Build

`python3 Source/build.py` bundles `Source/src` into `Windows App/app/index.html`. GitHub Actions builds the installer on every push.

## Phone editor (version 3)

- `Editor/web`: the phone editor page. `edit-core.js` holds the edit rules and is shared with the Windows renderer, so the preview and the final 4K video match.
- `Android`: the Android app (a thin shell around the page). GitHub Actions builds `Gadget-Studio.apk`.
- `Windows App/phone.js`: Send to phone (trim, level, previews, one `.studio.zip` in Google Drive) and the 4K render from the original recordings.
- Flow: Takes > Send to phone > open it on the phone > edit > Send > save in the `Gadget Studio` Drive folder > the PC renders to `Finished`.
- Signing: without the optional secrets `STUDIO_KEYSTORE_B64` and `STUDIO_KEY_PASS`, each APK gets a one-time key, so updating means uninstalling first. Never commit a key: this repository is public.
