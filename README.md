# STANDALONE — The Last Stronghold 最後の砦

A third-person samurai action and castle-conquest game that runs in the browser (three.js + TypeScript + Vite + Lenis).

Takamine is your clan's last castle. Nine rival castles held by three clans (Kurenai, Aoba, Kageyama) surround it. Lead your squad, take their castles with the sword, and hold what you take: the clans march to retake them, and the strongest clan lays siege to your home castle at night.

## Build

```sh
npm install
npm run dev        # http://localhost:5199
npm run build      # typecheck + production bundle in dist/
npm run changelog  # rebuild CHANGELOG.md from git history
```

## Launch trailer

30 s, 1080p, cut from the live game, in two versions:

- English: [`trailer/the-last-stronghold-trailer-en.mp4`](trailer/the-last-stronghold-trailer-en.mp4)
- 日本語: [`trailer/the-last-stronghold-trailer-ja.mp4`](trailer/the-last-stronghold-trailer-ja.mp4)

It is directed and scored in-engine by `src/trailer.ts`: scripted camera, time of day and armies, a WebAudio taiko and shakuhachi cue, titles drawn into a 2.39:1 frame, recorded with MediaRecorder. To re-shoot it, run `npm run dev`, open `http://localhost:5199/?trailer=en` (or `?trailer=ja`), click **Enter with sound** and wait 31 s. The dev server writes `trailer/raw-en.webm` (or `raw-ja.webm`), then:

```
ffmpeg -i trailer/raw-en.webm -r 30 -c:v libx264 -preset slow -crf 19 -pix_fmt yuv420p -c:a aac -b:a 192k -af "alimiter=limit=0.89:level=false,afade=t=out:st=29.6:d=0.9" -movflags +faststart trailer/the-last-stronghold-trailer-en.mp4
```

## Controls

WASD or arrow keys move · mouse look · LMB attack (hold for heavy) · RMB block · C roll · Space jump · 1-4 katana / naginata / yari / yumi · E interact · F squad follow · B build · T troops · M map · H help

## History

See [CHANGELOG.md](CHANGELOG.md) for the build status and every commit.
