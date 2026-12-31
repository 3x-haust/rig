# Bundled media

## Grand piano samples

`piano.rigkeys` is made from [Salamander Grand Piano V3](https://github.com/sfzinstruments/SalamanderGrandPiano) by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
Changes: 30 notes in 4 of the 16 velocity layers, shortened, retuned and encoded as AAC (`scripts/build-piano-pack.py`).

## YouTube media tools

RIG invokes these standalone programs locally. Their licenses and build notes are included in the bin folder.

* [yt-dlp 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12) with yt-dlp-ejs. [Source and build scripts](https://github.com/yt-dlp/yt-dlp/tree/2026.12.12). The PyInstaller distribution includes GPLv3+ components.
* [QuickJS-NG v0.18.0](https://github.com/quickjs-ng/quickjs/tree/v0.18.0), MIT.
* [FFmpeg](https://ffmpeg.org/download.html) via [ffmpeg-static b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1). See the platform README and LICENSE for build and source details.

The tools are provided without warranty. They run independently of the RIG audio engine.
