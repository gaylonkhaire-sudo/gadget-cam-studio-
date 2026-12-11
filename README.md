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
