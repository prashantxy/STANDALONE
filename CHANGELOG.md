# Changelog

Build and commit history for The Last Stronghold. Regenerate with `npm run changelog`.

## Latest build

- Status: passing (typecheck + production build)
- Bundle: dist/assets/vendor-nubnssWw.js 27.69 kB │ gzip: 8.22 kB
- Bundle: dist/assets/index-Wak3ptm7.js 213.04 kB │ gzip: 76.26 kB
- Bundle: dist/assets/three-BCqazXWF.js 601.53 kB │ gzip: 149.68 kB
- Built at commit `8cf587b` on 2026-12-18

## Commits

### 2026-12-19 · `8cf587b` · Launch trailer: 30 s cut directed, scored and recorded in-engine

- src/trailer.ts (dev only, ?trailer): 13 scripted shots through the live game: kanji open,
  dawn over Takamine, the three clans' castles on drum hits, a Kurenai war band on the road,
  your retainers holding the field before Takamine, the hero at golden hour drawing his katana,
  the night assault on Yamigawa, a drum-roll montage, and the seal slamming in over the castle
- Score in WebAudio: taiko and shime, a breathy shakuhachi line in D miyako-bushi, koto ostinato,
  drones, riser, hall reverb; scheduled sample-accurate against the cut
- Titles drawn in-frame in 2.39:1 letterbox, bilingual cards; MediaRecorder captures frame and
  sound, the dev server saves it, ffmpeg makes the 1080p H.264 MP4
- trailer/the-last-stronghold-trailer.mp4 added; README explains how to re-shoot it


### 2026-12-18 · `e8b69c1` · Samurai rebuilt: oval laced dō, ō-sode, three-tier kusazuri, kabuto with visor and shikoro, menpō

- Dō is a tapered oval of laced lamellar with a lacquered munaita, gilt edge, shoulder straps
  and cord belt; officers carry a small gilt mon instead of the white target ring
- Kusazuri: six hanging panels, three flaring tiers each
- Ō-sode: curved four-lame shoulder guards under a gilt kanmuri-ita; kote forearm plates and gloves
- Kabuto: ridged bowl, tehen ring, mabizashi visor, four laced shikoro lames, gilt-edged fukigaeshi
- Menpō half-mask with moustache and laced throat guard
- Legs: pleated hakama, laced haidate, suneate with gilt splints, tabi and waraji
- Lacing redrawn as dense silk cord in one clan colour with accent rows at the hem (no stripes)
- Archers (both sides) now wear armour; unarmoured figures get rounded forearms and gloves


### 2026-12-18 · `10e745c` · Logo, Lucide icons, gate cleanup

- Logo: vermilion seal with a three-roof tenshu; brand mark on the gate, intro and error screens; SVG favicon
- Lucide line icons at one size and 1.5 stroke in text colours: sound/mute buttons, resource counters,
  hotkey hints, pause menu, close buttons, urgent alerts
- Gate: title set straight on the scene over a soft bottom gradient, no stacked boxes, no outlined
  vertical STRONGHOLD, no dark slab, no rule under the top bar
- Post: chromatic aberration off, grain and vignette halved


### 2026-12-18 · `9ccfd18` · Moonlit nights: brighter moon key, blue sky fill, thinner night fog, exposure adapts after dark


### 2026-12-18 · `51e229b` · Ambient light from the live sky: environment probe, ground bounce, cleaner dusk and night

- The sky dome is re-captured into a PMREM environment every 1.5s as the day turns (sun disc
  and stars left out so the key light isn't counted twice), with a sunlit ground disc below for
  bounce. Metals (katana, iron, gold shachi) now reflect the sky instead of reading black
- Hemisphere light reduced to a soft moonlit fill; the old x1.7 boost is gone
- Day keys re-graded: cooler blue zenith, cleaner horizon, dusk amber instead of muddy red-brown,
  night fog blue-grey
- Torches glow faintly by day and carry the warm pools at night


### 2026-12-18 · `7d308f7` · Arrow keys move the samurai alongside WASD

Arrows are claimed from the page only in play; in the scroll story they still scroll.


### 2026-12-18 · `4e7eb74` · Desktop optimisation: pixel budget, adaptive quality, UI scale; landing scrolls again

- Render resolution follows a pixel budget so 4K/Retina screens don't render 30M px a frame
- Auto quality steps resolution down on long frames and back up with headroom; bloom and soft
  shadows drop on lower tiers. Pause menu: Graphics · Auto/High/Balanced/Low (saved)
- Interface scales with the window (laptop 0.8 to 4K 1.8); ultrawide padding; short-screen gate layout
- Debounced resize, DPR change when moving between monitors, WebGL check and context-lost recovery,
  audio suspends in background tabs, webkitAudioContext fallback for older Safari
- three.js split into its own long-cached chunk; es2022 target
- Fix: the faded gate still caught wheel and clicks over its bar/strip, blocking the scroll story;
  scrolling on the landing now enters straight into it


### 2026-12-18 · `aedf457` · Unslop the UI: quiet ink chrome, one vermilion accent, hanko seal signature

Audit fixes across gate, intro cards, HUD and menus:
- Removed red glows (HP bar, crosshair, loader, contested bar, kanji cards) and the glowing-dot logo
- Pills replaced by 8px controls, keycaps and flat tags; radius by size
- Warm sumi neutral ramp, three text roles, vermilion shu accent instead of neon red
- Sentence case everywhere: HUD statuses, map label, region titles; '!!' counter becomes 'Lost'
- Weights 400/500 for Latin, 700 kept only for Japanese display; no uppercase tracked labels
- 4px spacing grid, one easing curve, named transitions instead of 'all'
- Hanko seal (砦, 高) as the single signature: brand mark, player crest, active weapon key
- lang=ja on Japanese text with strict line breaking; Food/Aethershard read Rice/Sunstone

Process from unslop by @heydamir (CC BY 4.0).


### 2026-12-18 · `5994642` · Gate: drop the fill inside the sound button; countdown text only


### 2026-12-18 · `f06f9f5` · Landing gate: live samurai lineup, loading percentage, auto-enter with music, dark editorial theme

- World boots behind the gate; five clan samurai pose at Takamine's gate with key and rim light
- 0-100% loader tracks the real build; buttons unlock at 100%
- If nobody picks within 5s, it enters with music (resumes on first gesture if the browser holds audio)
- Editorial layout after Enjin's Samurai Avatar page, kept dark: vertical kanji, stacked title blocks, name tags


### 2026-12-18 · `9d4d035` · Samurai avatars: coloured odoshi lacing, crest variants (horns, antlers, crescent, kuwagata), chest mon, hakama


### 2026-12-18 · `3ca5663` · Valley dressing: cherry groves along the roads, torii and lanterns on every castle road


### 2026-12-18 · `114fa25` · Daylight pass: brighter exposure and sun, autumn valley palette, gravel courtyards in clan castles


### 2026-12-18 · `d6045e9` · Changelog: verified castle capture, retainers, and clan raid in browser


### 2026-12-18 · `1e37ca9` · Fix intro skirmish units leaking into the game; post archers stay at their castle


### 2026-12-18 · `75946ec` · Add build and commit history: CHANGELOG.md generator and README build steps


### 2026-12-18 · `4888314` · Home walls, towers and gate restyled: ishigaki, plaster parapets, yagura roofs, tiled gatehouse


### 2026-12-18 · `2f7cd7a` · Home keep rebuilt as a tenshu: plaster hall, stacked tile roofs, gold shachi, lit shoji


### 2026-12-18 · `8ee56d6` · Intro: battle camera looks down on the skirmish


### 2026-12-18 · `8a36f3e` · Samurai re-theme and nine-castle conquest

- Japanese materials: ishigaki stone, plaster, kawara tiles, lacquer, sakura,
  clan crests (player, Kurenai, Aoba, Kageyama) on nobori and sashimono
- Samurai characters: kabuto with crest, jingasa, shinobi, oni mask, sode and
  kusazuri plates; katana, naginata, yari, yumi, kanabo
- Nine rival castles generated on their own mounds with roads to the gate:
  battered stone walls, corner yagura, gatehouse, three-storey tenshu
- Conquest: kill a castle's garrison and hold the courtyard to take it;
  rewards, retainers hold it, daily tribute, +2 troop cap per castle
- Clans send war parties to retake your castles; strongest clan leads sieges
- Quests: First Blood, Nine Castles; map and compass show clan castles
- Intro: bilingual Japanese/English cards and a live skirmish on the field


### 2026-12-18 · `4680967` · Cinematic visual pass and Lenis scroll-story intro

- Post: film grain, chromatic aberration, grading, vignette, stronger bloom
- Floating dust and ember motes with bokeh-style depth falloff
- Generated normal maps for stone, wood, rock and terrain
- Rugged noise-displaced boulders replace low-poly rocks and cliffs
- Title is a Lenis-smoothed scroll story: camera flies through the real
  world across 6 chapters with a numbered index and counter
- UI restyled: Inter Tight, mono numerals, pills, red accent, no boxy panels


### 2026-12-18 · `a3a656d` · Fix enemies stuck in narrow pass; expose game state in dev builds


### 2026-12-18 · `b7afbc0` · Base game: world, fortress, combat, AI, sieges, capture and reclaim

- Procedural terrain with 7 regions, day/night, weather, fog
- Third-person warrior: sword/axe/spear/bow, combos, heavy, block, roll
- Fortress structures with HP, damage states, rubble, build/repair/upgrade
- Flow-field siege AI that breaches the weakest walls, climbers, archers
- Soldiers with orders and tower stations; survivors as workers
- Heartstone capture: fortress falls, occupation, exile camp, reclaim
- Quests, lore, HUD, build/troop/forge/map menus, save/load


### 2026-12-18 · `dd13ba1` · first commit: project scaffold (vite + three + typescript)

