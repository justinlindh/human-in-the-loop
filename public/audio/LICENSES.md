# Audio licences and provenance

Every file under `public/audio/` is listed here. Files marked *candidate* are for review and may be replaced.

Lossless FLAC masters of every shipped file, with manifests of checksums and sources, are the `audio-masters-9` pre-release on GitHub plus the add-on folders on the `audio-masters` branch of `justinlindh/human-in-the-loop-media`, later entries winning. Re-encode from those rather than from the lossy files here.

## Music

Seeds are listed to identify each take. ACE-Step renders that use its planner are not reproducible run to run (the same seed and settings give a different take), so the lossless masters (release `audio-masters-9` and its add-ons) are the only source copies; the files here are the shipped encodes made from them. Re-encode from the masters rather than re-rendering.

Generated with ACE-Step 1.5 (MIT code and weights; the model card permits commercial use of outputs). XL-sft 4B checkpoint with the 4B planner, 60 steps, 48 kHz. Each file is cut to a seamless loop and mastered to -18 LUFS.

| File | Era | Tempo, key | Loop |
|---|---|---|---|
| `music/classic/a_full.ogg` | Classic (playlist piece A, seed 4101) | 96 bpm, F major | 58 bars, 2:23.5 |
| `music/classic/b_full.ogg` | Classic (playlist piece B, seed 4102) | 96 bpm, F major | 58 bars, 2:25.0 |
| `music/classic/c_full.ogg` | Classic (playlist piece C, seed 4105) | 96 bpm, F major | 58 bars, 2:23.5 |
| `music/chatgbt/a_full.ogg` | ChatGBT (playlist piece A, seed 5201) | 102 bpm, Bb major | 58 bars, 2:17.8 |
| `music/chatgbt/b_full.ogg` | ChatGBT (playlist piece B, seed 5204) | 102 bpm, Bb major | 58 bars, 2:12.6 |
| `music/agents/a_full.ogg` | Agents (playlist piece A, seed 6201) | 108 bpm, D minor | 58 bars, 2:11.3 |
| `music/agents/b_full.ogg` | Agents (playlist piece B, seed 6203) | 108 bpm, D minor | 58 bars, 2:08.6 |
| `music/agents/c_full.ogg` | Agents (playlist piece C, seed 6206) | 108 bpm, D minor | 58 bars, 2:11.3 |
| `music/consolidation/a_full.ogg` | Consolidation (playlist piece A, seed 7201) | 90 bpm, A minor | 54 bars, 2:24.0 |
| `music/consolidation/b_full.ogg` | Consolidation (playlist piece B, seed 7203) | 90 bpm, A minor | 54 bars, 2:24.0 |
| `music/consolidation/c_full.ogg` | Consolidation (playlist piece C, seed 7206) | 90 bpm, A minor | 54 bars, 2:24.0 |
| `music/plateau/a_full.ogg` | Plateau (playlist piece A, seed 8201) | 84 bpm, Eb major | 50 bars, 2:21.2 |
| `music/plateau/b_full.ogg` | Plateau (playlist piece B, seed 8203) | 84 bpm, Eb major | 50 bars, 2:21.2 |
| `music/plateau/c_full.ogg` | Plateau (playlist piece C, seed 8206) | 84 bpm, Eb major | 50 bars, 2:21.2 |
| `music/preinternet/a_full.ogg` | Pre-internet (era mode, playlist piece A, seed 1102) | 100 bpm, C major | 10 bars, 24.0 s |
| `music/preinternet/b_full.ogg` | Pre-internet (era mode, playlist piece B, seed 1104) | 100 bpm, C major | 10 bars, 24.0 s |
| `music/dotcom/a_full.ogg` | Dot-com boom (era mode, playlist piece A, seed 1203) | 125 bpm, E minor | 10 bars, 19.2 s |
| `music/dotcom/b_full.ogg` | Dot-com boom (era mode, playlist piece B, seed 1204) | 125 bpm, E minor | 10 bars, 19.0 s |
| `music/dotcom_bust/a_full.ogg` | Dot-com bust (era mode, playlist piece A, seed 1212) | 85 bpm, E minor | 10 bars, 28.2 s |
| `music/dotcom_bust/b_full.ogg` | Dot-com bust (era mode, playlist piece B, seed 1215) | 85 bpm, E minor | 10 bars, 27.9 s |
| `music/web2/a_full.ogg` | Web 2.0 (era mode, playlist piece A, seed 1302) | 110 bpm, G major | 10 bars, 21.8 s |
| `music/web2/b_full.ogg` | Web 2.0 (era mode, playlist piece B, seed 1306) | 110 bpm, G major | 10 bars, 21.8 s |
| `music/radio_lofi/a_full.ogg` | Sad Lo-fi FM (boombox station, track A, seed 14012) | 78 bpm, Eb major | 24.6 s |
| `music/radio_lofi/b_full.ogg` | Sad Lo-fi FM (boombox station, track B, seed 14022) | 82 bpm, C minor | 46.8 s |
| `music/radio_lofi/c_full.ogg` | Sad Lo-fi FM (boombox station, track C, seed 14032) | 76 bpm, F minor | 25.8 s |
| `music/radio_synth88/a_full.ogg` | Synth 88 (boombox station, track A, seed 14111) | 116 bpm, A minor | 16.6 s |
| `music/radio_synth88/b_full.ogg` | Synth 88 (boombox station, track B, seed 14120) | 112 bpm, E minor | 17.5 s |
| `music/radio_synth88/c_full.ogg` | Synth 88 (boombox station, track C, seed 14130) | 118 bpm, D minor | 16.3 s |
| `music/radio_polka/a_full.ogg` | Polka Hour (boombox station, track A, seed 14212) | 126 bpm, F major | 15.4 s |
| `music/radio_polka/b_full.ogg` | Polka Hour (boombox station, track B, seed 14221) | 132 bpm, Bb major | 14.5 s |
| `music/radio_polka/c_full.ogg` | Polka Hour (boombox station, track C, seed 14231) | 124 bpm, C major | 15.4 s |
| `music/radio_bossa/a_full.ogg` | Bossa Nova Express (boombox station, track A, seed 14310) | 124 bpm, D minor | 15.2 s |
| `music/radio_bossa/b_full.ogg` | Bossa Nova Express (boombox station, track B, seed 14322) | 128 bpm, G minor | 15.0 s |
| `music/radio_bossa/c_full.ogg` | Bossa Nova Express (boombox station, track C, seed 14332) | 120 bpm, A minor | 16.0 s |
| `music/radio_elevator/a_full.ogg` | Elevator Jazz (boombox station, track A, seed 14410) | 92 bpm, C major | 21.3 s |
| `music/radio_elevator/b_full.ogg` | Elevator Jazz (boombox station, track B, seed 14422) | 88 bpm, F major | 21.5 s |
| `music/radio_elevator/c_full.ogg` | Elevator Jazz (boombox station, track C, seed 14432) | 96 bpm, G major | 20.0 s |
| `music/radio_funk/a_full.ogg` | Office Funk (boombox station, track A, seed 14510) | 104 bpm, E minor | 18.6 s |
| `music/radio_funk/b_full.ogg` | Office Funk (boombox station, track B, seed 14522) | 100 bpm, A minor | 19.2 s |
| `music/radio_funk/c_full.ogg` | Office Funk (boombox station, track C, seed 14530) | 108 bpm, D major | 17.8 s |
| `music/title/a_full.ogg` | Title | 104 bpm, F major | 8 bars |

The Classic, ChatGBT, Agents, Consolidation and Plateau playlist pieces were rendered at 2:45 with section tags (intro, verse, marimba chorus, a verse with a guitar counter-melody, a breakdown, a build, and a final chorus), then cut to a bar-line loop that starts after the intro and includes the breakdown.

## Music night dance breaks

Generated with ACE-Step 1.5 (MIT code and weights; commercial use of outputs permitted): the XL-sft 4B checkpoint plus the 4B planner, 60 steps, 48 kHz. Each genre has two tracks, each with its own lead instrument. Each is an original short piece: rendered at 24 s, cut at a natural ending between 15 and 20 s, faded, and mastered to about -18 LUFS, the same loudness as the stingers (Sad Lo-fi uses a gentle limiter to get there).

| File | Genre | Tempo, key | Length |
|---|---|---|---|
| `music_night/corporate_synthwave.ogg` | Corporate Synthwave | 118 bpm, A minor | 15.6 s |
| `music_night/motivational_polka.ogg` | Motivational Polka | 124 bpm, F major | 18.9 s |
| `music_night/aggressive_bossa_nova.ogg` | Aggressive Bossa Nova | 132 bpm, D minor | 16.4 s |
| `music_night/sad_lofi.ogg` | Sad Lo-fi | 80 bpm, Eb major | 17.8 s |
| `music_night/corporate_synthwave_2.ogg` | Corporate Synthwave, saxophone lead (seed 9803) | 112 bpm, E minor | 19.8 s |
| `music_night/motivational_polka_2.ogg` | Motivational Polka, clarinet and trumpet lead (seed 9813) | 132 bpm, Bb major | 15.3 s |
| `music_night/aggressive_bossa_nova_2.ogg` | Aggressive Bossa Nova, flute lead (seed 9824) | 126 bpm, G minor | 19.7 s |
| `music_night/sad_lofi_2.ogg` | Sad Lo-fi, muted jazz guitar lead (seed 9831) | 76 bpm, C minor | 17.8 s |

## Moments

### `moments/printer_smash.ogg`

A 15.7 s original aggressive rap for the scene where staff wreck the jammed printer outside. It is rapped entirely in the game's invented gibberish lexicon. Nothing comes from any existing song: no melody, lyric or sample.

- **Model:** ACE-Step 1.5 (MIT code and weights; commercial use of outputs permitted), the XL-sft 4B checkpoint plus the 4B planner, 60 steps, CFG 7.0, shift 3.0, 48 kHz.
- **Settings:** seed 6613, 88 bpm, F minor, vocals on, rendered at 20 s.
- **Cut and master:** cut just after the hook's final line with a 0.35 s fade, mastered to -18 LUFS.
- **Caption:** "aggressive 90s hardcore hip hop, hard boom bap drums, deep 808 bass, menacing minor key bassline, gritty and dark, angry male rapper, fast aggressive rap vocals, shouted hook with gang vocals, raw mix, eerie piano stabs, heavy kick, menacing and confrontational".
- **Lyrics** (structure tags as given to the model):

  ```
  [Verse - aggressive rap, fast and punchy]
  Nuffa dolu, nopu ta, tebi ba, no-la
  Pomi weh? Nopu! Nuffa dolu, ta-ta-ta
  Yobi yobi, meloo nopu, soomah dolu ba
  Nuffa! Tebi! Dolu nopu, pomi la!

  [Chorus - shouted gang vocals]
  Nopu! Nopu! Nuffa dolu ba!
  Nopu! Nopu! Tebi pomi la!
  ```

### `moments/y2k_clock.ogg`

The sound of the countdown to the year 2000: a clock ticking faster over a rising drone, a stop at midnight, then single ticks.

| Part | Source |
|---|---|
| tick | freesound.org 'Tick Tock' by StarNinjas37, CC0 1.0 (https://freesound.org/people/StarNinjas37/sounds/547305/) |
| drone | Stable Audio 3 Small SFX, generated locally, seed 0, prompt "slow tense rising drone swelling louder and higher to a peak, suspense build up, no drums" |

## City pop set

One style for the big moments, generated locally. Each take was screened, widened above 200 Hz, lifted slightly above 7 kHz where noted, and mastered to -18 LUFS.

ACE Music v1 Flash is under the [ACE Music v1 Flash Community License](https://huggingface.co/ACE-Music/ACE-Music-V1-Flash/blob/main/LICENSE). It claims no rights in outputs and allows commercial use while annual revenue is under USD 500,000; outputs may not be used to train other AI models. Its attribution link is asked of products that use the model or a derivative of it, not of individual audio files, and the game ships only finished audio. ACE-Step 1.5 is MIT licensed.

| File | Cue | Model and seed | Length |
|---|---|---|---|
| `stingers/launch.ogg` | the company's filmed first launch | ACE Music V1 Flash, 40002 | 4.6 s |
| `stingers/launch_short.ogg` | every other new product launch: the last bar of the same take | ACE Music V1 Flash, 40002 | 2.1 s |
| `stingers/era.ogg` | era arrival | ACE-Step 1.5 XL-sft plus 4B planner, 40008 | 6.2 s |
| `stingers/era_dotcom.ogg` | dot-com era arrival, top end softened by 7 dB | ACE Music V1 Flash, 41003 | 6.3 s |
| `stingers/office.ogg` | office upgrade | ACE Music V1 Flash, 41001 | 4.3 s |
| `stingers/win.ogg` | win | ACE Music V1 Flash, 41002 | 10.1 s |
| `stingers/gameover.ogg` | game over, top end raised by 8 dB | ACE Music V1 Flash, 40009 | 9.8 s |
| `music/classic/d_full.ogg` | Classic playlist, the office groove: 16 bars at 108 bpm, C major, loops | ACE Music V1 Flash, 40001 | 35.6 s |

## Stingers (candidates)

Generated with ACE-Step 1.5 using the same model and settings as the music (XL-sft 4B plus the 4B planner, 60 steps, 48 kHz) and the shared instrument core. Each was rendered at 12 s, then cut at a quiet point near its target length, faded out and mastered to -18 LUFS.

| File | Cue | Length |
|---|---|---|
| `stingers/waffle.ogg` | Waffle Party | 9.6 s |
| `stingers/era_preinternet.ogg` | pre-internet era arrival (ACE-Step XL-sft plus 4B planner, seed 9914) | 4.3 s |
| `stingers/era_web2.ogg` | Web 2.0 era arrival (same pipeline, seed 9931) | 4.3 s |
| `stingers/dotcom_bust.ogg` | the dot-com bust begins (same pipeline, seed 9941) | 4.6 s |
| `stingers/feat.ogg` | a feat unlocks a theme pack; not ACE-Step: Kenney (kenney.nl), CC0 1.0: rpg-audio metalLatch, then music-jingles SAX02 from 0.22 s, levelled to -20 dBFS RMS | 1.1 s |

## UI sounds (candidates)

From Kenney's "Interface Sounds" pack, CC0 1.0 (public domain; credit to Kenney, kenney.nl, is optional and appreciated). Each is trimmed, mono and peak-normalized to -3 dBFS.

| File | Source |
|---|---|
| `ui/click.ogg` | click_002 |
| `ui/open.ogg` | maximize_006 |
| `ui/close.ogg` | minimize_006 |
| `ui/confirm.ogg` | confirmation_002 |
| `ui/error.ogg` | error_004 |
| `ui/blip.ogg` | select_001 |
| `ui/coin.ogg` | glass_002 |
| `ui/decision.ogg` | question_001 |
| `ui/goal.ogg` | confirmation_004 |
| `ui/unlock.ogg` | maximize_008 |

Meter beads and moulded buttons, mono, trimmed short and dry:

| File | Source |
|---|---|
| `ui/bead_1.ogg` to `ui/bead_5.ogg` | freesound.org 'Woodblock-soft.wav' by hollandm, CC0 1.0 (https://freesound.org/people/hollandm/sounds/692828/), five takes varied by playback rate and damping |
| `ui/bead_drop.ogg` | the same woodblock, three strikes layered a few milliseconds apart and lowered |
| `ui/press.ogg` | freesound.org 'UI Click Soft Tap' by Qvantor, CC0 1.0 (https://freesound.org/people/Qvantor/sounds/878237/), trimmed and filtered |
| `ui/press_main.ogg` | the same tap lowered, layered with Kenney (kenney.nl) impact-sounds impactWood_light_002, CC0 1.0 |
| `sfx/cheer_whoo.ogg` | the group cheer for launches, the Waffle Party and the end of a music night: freesound.org 'Voice_Crowd_Small_Expression_Applause_Cheer_Stereo' by Nox_Sound (https://freesound.org/people/Nox_Sound/sounds/752709/) with 'Small applause' by Breviceps (https://freesound.org/people/Breviceps/sounds/462362/), both CC0 1.0, trimmed, faded and levelled |
| `sfx/launch_press.ogg` | the launch button: freesound.org 'switching_a_rattling_lever_with_room_ambience.wav' by mediatheksuche (https://freesound.org/people/mediatheksuche/sounds/623712/) with 'jp_lightswitch02.wav' by JPolito (https://freesound.org/people/JPolito/sounds/391699/) 85 ms later, both CC0 1.0, trimmed, filtered and lightly saturated |
| `sfx/rocket_beep.ogg` | the rocket's countdown: freesound.org 'Microwave oven beeps.flac' by TRP, CC0 1.0 (https://freesound.org/people/TRP/sounds/572534/), one beep |
| `sfx/rocket_launch.ogg` | freesound.org 'Rocket Launch' by qubodup, CC0 1.0 (https://freesound.org/people/qubodup/sounds/840511/), a firework rocket, over a rumble and a whoosh generated with Stable Audio 3 Small-SFX (Stability AI Community License, which permits use of outputs) |
| `sfx/rocket_cable.ogg` | freesound.org 'Stretch - Medium' by NearTheAtmoshphere, CC0 1.0 (https://freesound.org/people/NearTheAtmoshphere/sounds/676987/), trimmed |
| `sfx/rocket_powerdown.ogg` | freesound.org 'Power Cord Unplug 1_2' by Joao_Janz (https://freesound.org/people/Joao_Janz/sounds/477641/), then 'Vacuum Cleaner' by AO-SoundPawz (https://freesound.org/people/AO-SoundPawz/sounds/542149/) switching off, both CC0 1.0, trimmed, filtered and faded |
| `sfx/rocket_thud.ogg` | freesound.org 'Box Falling Down' by danlucaz, CC0 1.0 (https://freesound.org/people/danlucaz/sounds/500283/), trimmed |
| `sfx/rocket_popper.ogg` | freesound.org 'partypopper.flac' by Streety, CC0 1.0 (https://freesound.org/people/Streety/sounds/26349/), trimmed |
| `sfx/scene_treehouse.ogg` | the treehouse's closing scene, mixed from freesound.org recordings, all CC0 1.0: 'Woodblock-soft' by hollandm (https://freesound.org/people/hollandm/sounds/692828/), 'giggle4' by Reitanna (https://freesound.org/people/Reitanna/sounds/235165/), a short chuckle by amoyssiadis (https://freesound.org/people/amoyssiadis/sounds/397673/), 'Creaking Floorboards 13' by qubodup (https://freesound.org/people/qubodup/sounds/802595/), 'LeavesRustlingFast07' by falcospizaetus (https://freesound.org/people/falcospizaetus/sounds/489941/), 'Popping Cork' by milcahrawr (https://freesound.org/people/milcahrawr/sounds/622150/) and 'partypopper.flac' by Streety (https://freesound.org/people/Streety/sounds/26349/) |
| `sfx/step_pop.ogg` | a step toward what the company is for, freesound.org, all CC0 1.0: 'Thump' by Macif (https://freesound.org/people/Macif/sounds/207824/), 'Mouth pop 2' by hollandm (https://freesound.org/people/hollandm/sounds/691907/) and 'partypopper.flac' by Streety (https://freesound.org/people/Streety/sounds/26349/) |
| `sfx/step_cheer_fem_1.ogg`, `_fem_2` | the step's cheers, CC0 1.0: 'VOXWoo01' by melisandepope (https://freesound.org/people/melisandepope/sounds/572603/) and 'yay' by Reitanna (https://freesound.org/people/Reitanna/sounds/241487/) |
| `sfx/step_cheer_masc_1.ogg`, `_masc_2` | the step's cheers, CC0 1.0: 'MaleVoiceWoohoo' by melisandepope (https://freesound.org/people/melisandepope/sounds/557125/) and 'Joyful - Wouhouh' by Sadiquecat (https://freesound.org/people/Sadiquecat/sounds/801291/) |
| `sfx/scene_heart.ogg` | the pixel heart's closing scene, mixed from freesound.org recordings, all CC0 1.0: footsteps by monte32 (https://freesound.org/people/monte32/sounds/405114/), 'Thump' by Macif (https://freesound.org/people/Macif/sounds/207824/), 'SingleKnock_Wood' by NoisyRedFox (https://freesound.org/people/NoisyRedFox/sounds/742356/), 'EffortNoise' by Keskaowl (https://freesound.org/people/Keskaowl/sounds/507730/), 'click2' by florian_reinke (https://freesound.org/people/florian_reinke/sounds/63532/), 'Toy Xylophone' by JappeHallunken (https://freesound.org/people/JappeHallunken/sounds/501300/) and 'partypopper.flac' by Streety; the heartbeat is generated with Stable Audio 3 Small-SFX (Stability AI Community License, which permits use of outputs) |
| `sfx/scene_lighthouse.ogg` | the lighthouse's closing scene, mixed from freesound.org recordings, all CC0 1.0: claps by Sorinious_Genious (https://freesound.org/people/Sorinious_Genious/sounds/561119/, https://freesound.org/people/Sorinious_Genious/sounds/561089/), switches by tbrook (https://freesound.org/people/tbrook/sounds/348225/) and Philip_Berger (https://freesound.org/people/Philip_Berger/sounds/788643/), 'Box Falling Down' by danlucaz (https://freesound.org/people/danlucaz/sounds/500283/), 'Neon Lamp, Switch On, Hum' by Kinoton (https://freesound.org/people/Kinoton/sounds/351430/), 'Inhale / Gasp' by ceoux (https://freesound.org/people/ceoux/sounds/338197/), a sheet of paper by qubodup (https://freesound.org/people/qubodup/sounds/873835/) and 'partypopper.flac' by Streety; the beam sweep is generated with Stable Audio 3 Small-SFX |
| `sfx/scene_lighthouse_cheer.ogg` | the lighthouse's cheer, freesound.org recordings, CC0 1.0: melisandepope (https://freesound.org/people/melisandepope/sounds/572603/, https://freesound.org/people/melisandepope/sounds/557125/) and Reitanna (https://freesound.org/people/Reitanna/sounds/241487/) |

The three period chat pings are original synthesis (no samples), mono, with a soft high shelf and peaks at or below -3 dBFS, released CC0 by the project:

| File | Used for |
|---|---|
| `ui/desknet_ping.ogg` | a new message in DeskNet (pre-internet): a two-tone square-wave terminal beep |
| `ui/awayim_ping.ogg` | a new message in AwayIM (dot-com): a rising three-note triangle pluck |
| `ui/hipcheck_ping.ogg` | a new message in HipCheck (Web 2.0): a short glass FM-bell tap |

## Sound effects and ambience (candidates)

All are CC0 1.0 (public domain), from Kenney's packs (kenney.nl) and from freesound.org. Credit isn't required; it's recorded here anyway. Each sound is made to one soft, cozy feel:
- trimmed, mono 48 kHz, with a gentle high-shelf cut above 7 kHz
- loudness-matched: the loudest 400 ms window at -20 dBFS RMS, peaks at or below -3 dBFS
- the ambience loop is quieter (-32 dBFS RMS) and crossfaded into a seamless loop
- the office printer beep loop is quieter (-24 dBFS RMS) and loops seamlessly as a whole file; its beeps are synthesized here (sine plus third harmonic)
- the smash crash has a 1.5 to 4 kHz dip so it sits under the printer rap's vocal
- the level-up chime is quieter (-24 dBFS RMS) because it plays often under the music; it and the promotion fanfare are additive synthesis made here

| File | Source |
|---|---|
| `sfx/hire.ogg` | Kenney (kenney.nl), CC0 1.0: music-jingles PIZZI02 |
| `sfx/resign.ogg` | Kenney (kenney.nl), CC0 1.0: rpg-audio doorClose_1 |
| `sfx/alarm.ogg` | the incident alert: the first half second of `sfx/outage.ogg`'s recording, 6 dB under it |
| `sfx/save.ogg` | Kenney (kenney.nl), CC0 1.0: digital-audio threeTone1 |
| `sfx/award.ogg` | Kenney (kenney.nl), CC0 1.0: music-jingles STEEL00 |
| `sfx/reward.ogg` | Kenney (kenney.nl), CC0 1.0: rpg-audio handleCoins |
| `sfx/bad.ogg` | Kenney (kenney.nl), CC0 1.0: digital-audio lowDown |
| `sfx/pop.ogg` | Kenney (kenney.nl), CC0 1.0: interface-sounds pluck_001 |
| `sfx/outage.ogg` | the outage alarm, one blast: freesound.org 'Diving alarm from USS Woodrow Wilson' by mkjunker, CC0 1.0 (https://freesound.org/people/mkjunker/sounds/156672/), trimmed, high-passed at 60 Hz, at -16 dBFS RMS with no high-shelf cut |
| `sfx/fixed.ogg` | Kenney (kenney.nl), CC0 1.0: digital-audio powerUp2 |
| `sfx/door.ogg` | Kenney (kenney.nl), CC0 1.0: rpg-audio doorOpen_1 |
| `sfx/move.ogg` | Kenney (kenney.nl), CC0 1.0: impact-sounds impactSoft_heavy_001 |
| `sfx/foosball.ogg` | Kenney (kenney.nl), CC0 1.0: impact-sounds impactWood_light_001 |
| `sfx/arcade.ogg` | Kenney (kenney.nl), CC0 1.0: digital-audio pepSound1 |
| `sfx/pingpong.ogg` | freesound.org 'ping pong ball.WAV' by cj_ascoli, CC0 1.0 (https://freesound.org/people/cj_ascoli/sounds/444372/) |
| `sfx/cooler_glug.ogg` | freesound.org 'drain finishing/glug' by brittmosel, CC0 1.0 (https://freesound.org/people/brittmosel/sounds/529300/), cut to 0.6 s with a fade |
| `sfx/coffee.ogg` | freesound.org 'Coffee Machine - Select Pod.wav' by SpaceJoe, CC0 1.0 (https://freesound.org/people/SpaceJoe/sounds/344458/) |
| `sfx/dog.ogg` | freesound.org 'single bark - small to medium dog' by haulaway, CC0 1.0 (https://freesound.org/people/haulaway/sounds/630648/) |
| `sfx/cat.ogg` | freesound.org 'cat meow short' by skymary, CC0 1.0 (https://freesound.org/people/skymary/sounds/412017/) |
| `sfx/farewell.ogg` | Kenney (kenney.nl), CC0 1.0: music-jingles STEEL02 |
| `sfx/office/fridge_open.ogg` | freesound.org 'fridge_door_open 01.wav' by ShadowSilhouette, CC0 1.0 (https://freesound.org/people/ShadowSilhouette/sounds/489748/) |
| `sfx/office/fridge_close.ogg` | freesound.org 'fridge_door_close 01.wav' by ShadowSilhouette, CC0 1.0 (https://freesound.org/people/ShadowSilhouette/sounds/489749/) |
| `sfx/office/agent_desk.ogg`, `agent_in.ogg`, `agent_out.ogg` | generated with Stable Audio 3 Small-SFX (Stability AI Community License, which permits use of outputs): a monitor blip, a soft puff and a soft sinking thud, trimmed and layered |
| `sfx/office/agent_typing.ogg` | freesound.org 'typing on laptop keyboard reverb 2.wav' by Sorinious_Genious, CC0 1.0, an 8 s loop (https://freesound.org/people/Sorinious_Genious/sounds/561104/) |
| `sfx/office/fridge_hum.ogg` | freesound.org 'Fridge hum loud Saint John 191002.flac' by TRP, CC0 1.0, a 4 s loop (https://freesound.org/people/TRP/sounds/573933/) |
| `sfx/office/printer_beep.ogg` | own synthesis over freesound.org 'Clearing a paper jam.wav' by vacuumfan7072, CC0 1.0 (https://freesound.org/people/vacuumfan7072/sounds/421481/) |
| `sfx/office/printer_smash.ogg` | freesound.org 'CRASH!.wav' by reddagger, CC0 1.0, with a 1.5 to 4 kHz dip (https://freesound.org/people/reddagger/sounds/249873/) |
| `sfx/office/stapler.ogg` | freesound.org 'sqeeeek_stapler.wav' by sqeeeek, CC0 1.0 (https://freesound.org/people/sqeeeek/sounds/237108/) |
| `sfx/office/memo.ogg` | freesound.org 'soft electronic ping' by Metrolynn, CC0 1.0 (https://freesound.org/people/Metrolynn/sounds/719210/) |
| `sfx/office/banner.ogg` | freesound.org 'cloth flap' by ssierra1202, CC0 1.0 (https://freesound.org/people/ssierra1202/sounds/391945/) |
| `sfx/growth/level_up.ogg` | own synthesis (additive), CC0 1.0 |
| `sfx/growth/promotion.ogg` | own synthesis (additive), CC0 1.0 |
| `sfx/growth/trait.ogg` | Kenney (kenney.nl), CC0 1.0: interface-sounds drop_002 |
| `sfx/disk_seek.ogg` | own synthesis (noise bursts and a motor tone), CC0 1.0: a floppy drive seeking |
| `sfx/cd_tray.ogg` | own synthesis (motor whir and clicks), CC0 1.0: a CD tray sliding out |
| `sfx/retail_box.ogg` | own synthesis (filtered noise), CC0 1.0: a cardboard box set down |
| `sfx/dotcom_bell.ogg` | own synthesis (inharmonic partials), CC0 1.0: a desk bell |
| `sfx/letter_ping.ogg` | generated with Stable Audio 3 Small-SFX (Stability AI Community License, which permits use of outputs), a dry wooden tick with a small ping, trimmed to 0.5 s with a fade |
| `sfx/red_tick.ogg` | freesound.org 'single-tick.wav' by DeltaCode, CC0 1.0 (https://freesound.org/people/DeltaCode/sounds/668355/), silence trimmed, level set |
| `sfx/red_tock.ogg` | freesound.org 'clock_tickC_reversed-bass_trebble-boosted' by Mohagged, CC0 1.0 (https://freesound.org/people/Mohagged/sounds/810939/), silence trimmed, level set |
| `sfx/deal_handbell.ogg` | freesound.org 'Ringing bell - happy.wav' by domrodrig, CC0 1.0 (https://freesound.org/people/domrodrig/sounds/116779/), two strikes of the one recording 180 ms apart (the second 2.5 dB softer, 1.5% higher in pitch, the first ring damped as it lands), trimmed with a short fade |
| `sfx/deal_box.ogg` | freesound.org 'Cash Register Purchase' by Zott820, CC0 1.0 (https://freesound.org/people/Zott820/sounds/209578/), cut to 0.7 s from the first sound with a fade, levelled to -20 LUFS |
| `sfx/deal_bell_preinternet.ogg` | freesound.org 'Typewriter Bell.wav' by ramsamba, CC0 1.0 (https://freesound.org/people/ramsamba/sounds/318687/), cut to 0.7 s with a fade, levelled to -20 LUFS |
| `sfx/deal_bell_dotcom.ogg` | freesound.org 'Computer Chimes - Notification.aif' by marlonnnnnn, CC0 1.0 (https://freesound.org/people/marlonnnnnn/sounds/351879/), cut to 0.7 s with a fade, levelled to -20 LUFS |
| `sfx/deal_bell_web2.ogg` | freesound.org '[UI Sound] Approval - High Pitched Bell Synth' by GabFitzgerald, CC0 1.0 (https://freesound.org/people/GabFitzgerald/sounds/625174/), cut to 0.7 s with a fade, levelled to -20 LUFS |
| `sfx/radio_click.ogg` | freesound.org 'AutoRadio-Tlacitko.WAV' by Dr. Macak, CC0 1.0 (https://freesound.org/people/Dr.%20Macak/sounds/484421/), cut to 0.5 s with a fade, levelled |
| `sfx/radio_tune.ogg` | freesound.org 'radio knob' by keatonblack, CC0 1.0 (https://freesound.org/people/keatonblack/sounds/731859/), the first 0.88 s with a fade, levelled |
| `sfx/deal_bell_agents.ogg` | freesound.org 'Simple or Cute UI / UX / Interface Pause sound' by Feraly_, CC0 1.0 (https://freesound.org/people/Feraly_/sounds/836452/), levelled to -20 LUFS |
| `sfx/sledge_leader.ogg` | the 1984-parody leader's drone: Qwen3-TTS 1.7B VoiceDesign (Apache-2.0), invented gibberish in the game's lexicon, slow flat delivery from the prompt (no pitch or time change), cut pause to pause (8.1 s loop) and band-limited with slap echoes for a PA sound; released CC0 by the project |
| `sfx/sledge_run.ogg` | the run-in sting: ACE-Step 1.5 XL-sft 4B plus 4B planner, recipe stinger_sledge_run, seed 9961, cut to 2.8 s; released CC0 by the project |
| `sfx/sledge_shatter.ogg` | the screen smash: freesound.org 'Big Mirror Crashing in Other Room' by egeexyz, CC0 1.0 (https://freesound.org/people/egeexyz/sounds/701710/), layered with 'TV Static Sound' by Kleber_KGF, CC0 1.0 (https://freesound.org/people/Kleber_KGF/sounds/354019/) as the white-flash tail |
| `ambience/typing.ogg` | freesound.org 'Keyboard typing.WAV' by beansqueso31, CC0 1.0 (https://freesound.org/people/beansqueso31/sounds/223101/) |

## Training scenes

Mono, short and dry, in `sfx/training/`. Freesound recordings are all CC0 1.0 and are cut, filtered, levelled and re-pitched by playback rate. "Cast voices" are lines and the crowd bed from this game's own voice files (see Voices).

| File | Source |
|---|---|
| `sfx/training/train_stat1_*`, `train_stat2_*`, `train_stat3_*`, `train_biggest_*` | the meter woodblock: 'Woodblock-soft.wav' by hollandm (https://freesound.org/people/hollandm/sounds/692828/) |
| `sfx/training/train_zero_*` | 'UI Click Soft Tap' by Qvantor (https://freesound.org/people/Qvantor/sounds/878237/) |
| `sfx/training/train_greeting_*`, `train_chord_*` | 'Kalimba C1' by dvdfu (https://freesound.org/people/dvdfu/sounds/536551/) |
| `sfx/training/train_held_*` | 'overall quality of single note - flute - C4' by yano1 (https://freesound.org/people/yano1/sounds/257363/) |
| `sfx/training/train_breakthrough` | the kalimba and woodblock above, with two cast voices |
| `sfx/training/train_idea` | 'Standing lamp switch onoff.wav' by greatsoundstube (https://freesound.org/people/greatsoundstube/sounds/631539/) and the kalimba above |
| `sfx/training/train_loop_course` | cast voices (the crowd bed, muffled), 'turning page 2' by supersnd (https://freesound.org/people/supersnd/sounds/215743/), 'Page Turn Free' by AardsReal (https://freesound.org/people/AardsReal/sounds/842183/), 'Writing Short with Pencil' by WaltzOfTheWifi (https://freesound.org/people/WaltzOfTheWifi/sounds/742623/) |
| `sfx/training/train_loop_workshop` | 'marker-whiteboard-squeak01' by newagesoup (https://freesound.org/people/newagesoup/sounds/335956/), 'Squeaking.aif' by esperri (https://freesound.org/people/esperri/sounds/119153/), the woodblock above and two cast voices |
| `sfx/training/train_loop_conference` | cast voices (the crowd bed, muffled), 'Barcode Scanner Beep' by Qvantor (https://freesound.org/people/Qvantor/sounds/883510/), 'cup_01.wav' and 'cup_02.wav' by Nightflame (https://freesound.org/people/Nightflame/sounds/368614/, https://freesound.org/people/Nightflame/sounds/368613/), 'Clink.ogg' by egomassive (https://freesound.org/people/egomassive/sounds/536780/) |

## Voices (candidates)

**Barks.** Gibberish in the game's own invented lexicon, which is not Simlish and not any real language. There are 7 emotions (happy, annoyed, tired, questioning, excited, laughing, sighing), up to 2 takes each, in one sprite per bank. Offsets are in `src/audio/assets.json`.
- **Generation:** each voice was cloned from a neutral reference clip of the listed voice.
- **Selection:** every kept take passed a speaker-gender classifier check (p >= 0.98; 0.99 for designed male voices) and a 0.4 to 2.2 s length window, then was picked by timbre match to the reference.
- **Mastering:** -20 LUFS, limiter at -2 dBFS, and no pitch processing. Each bark ends 40 ms after its level falls 30 dB below its peak (a short fade), so no room-like tail rings into a group cheer.

**Models and licences:**
- Chatterbox-Turbo, Resemble AI: MIT code and weights. Its outputs carry an inaudible Perth watermark that marks them as AI-generated.
- Zonos v0.1 transformer, Zyphra: Apache-2.0 code and weights.
- Qwen3-TTS, Alibaba Qwen: Apache-2.0. It supplied the reference voices (the CustomVoice presets, and the designed voices via VoiceDesign plus Base cloning).

Only rendered audio ships, and none of these licences place conditions on generated output.

| File | Set | Bark model | Reference voice | Barks |
|---|---|---|---|---|
| `voice/fem_serena.ogg` | fem | Chatterbox-Turbo (MIT; Perth watermark) | Qwen3-TTS CustomVoice preset speaker "serena" | 14 |
| `voice/fem_vivian.ogg` | fem | Chatterbox-Turbo (MIT; Perth watermark) | Qwen3-TTS CustomVoice preset speaker "vivian" | 13 |
| `voice/fem_ono_anna.ogg` | fem | Chatterbox-Turbo (MIT; Perth watermark) | Qwen3-TTS CustomVoice preset speaker "ono_anna" | 14 |
| `voice/fem_sohee.ogg` | fem | Zonos v0.1 transformer (Apache-2.0) | Qwen3-TTS CustomVoice preset speaker "sohee" | 14 |
| `voice/masc_ryan.ogg` | masc | Chatterbox-Turbo (MIT; Perth watermark) | Qwen3-TTS CustomVoice preset speaker "ryan" | 14 |
| `voice/masc_aiden.ogg` | masc | Chatterbox-Turbo (MIT; Perth watermark) | Qwen3-TTS CustomVoice preset speaker "aiden" | 14 |
| `voice/masc_dylan.ogg` | masc | Chatterbox-Turbo (MIT; Perth watermark) | Qwen3-TTS CustomVoice preset speaker "dylan" | 14 |
| `voice/masc_eric.ogg` | masc | Chatterbox-Turbo (MIT; Perth watermark) | Qwen3-TTS CustomVoice preset speaker "eric" | 14 |
| `voice/masc_uncle_fu.ogg` | masc | Zonos v0.1 transformer (Apache-2.0) | Qwen3-TTS CustomVoice preset speaker "uncle_fu" | 14 |
| `voice/fem_alto40.ogg` | fem | Zonos v0.1 transformer (Apache-2.0) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 14 |
| `voice/fem_crisp.ogg` | fem | Zonos v0.1 transformer (Apache-2.0) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 14 |
| `voice/fem_deadpan.ogg` | fem | Zonos v0.1 transformer (Apache-2.0) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 13 |
| `voice/fem_breathy.ogg` | fem | Chatterbox-Turbo (MIT; Perth watermark) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 14 |
| `voice/fem_raspy50.ogg` | fem | Chatterbox-Turbo (MIT; Perth watermark) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 12 |
| `voice/fem_nasal.ogg` | fem | Chatterbox-Turbo (MIT; Perth watermark) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 14 |
| `voice/fem_sixty.ogg` | fem | Chatterbox-Turbo (MIT; Perth watermark) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 14 |
| `voice/masc_crisp.ogg` | masc | Zonos v0.1 transformer (Apache-2.0) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 13 |
| `voice/masc_deadpan.ogg` | masc | Zonos v0.1 transformer (Apache-2.0) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 14 |
| `voice/masc_gruff50.ogg` | masc | Chatterbox-Turbo (MIT; Perth watermark) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 13 |
| `voice/masc_laidback.ogg` | masc | Chatterbox-Turbo (MIT; Perth watermark) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 13 |
| `voice/masc_sixty.ogg` | masc | Zonos v0.1 transformer (Apache-2.0) | a voice designed with Qwen3-TTS VoiceDesign (text description), cloned with Qwen3-TTS Base | 14 |

`voice/crowd.ogg` (candidate) is a looping crowd bed mixed from the barks above: scattered, low-passed, -26 LUFS, no pitch processing.
