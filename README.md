# Brick &amp; Board · Skate Plaza

A low-poly 3D skateboarding progression game that runs in a desktop browser.
Ride the blue-brick plaza, link the checkpoint line, stack wins, unlock faster
hardware, draw floating pet pals and claim a daily drop.

Built with **Three.js + Vite**, with all art, UI and audio generated in code.

## Run it

```bash
cd skate-plaza
npm install
npm run dev
```

Then open the URL printed by Vite (usually `http://localhost:5173`).

For a production bundle:

```bash
npm run build
npm run preview
```

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | Push / accelerate |
| `S` / `↓` | Brake (and roll switch at a stop) |
| `A` `D` / `←` `→` | Carve / turn |
| `Space` | Ollie |
| Mouse drag | Orbit the third-person camera |
| Mouse wheel | Zoom the camera |
| `C` | Snap the camera behind the skater |
| `E` | Use a nearby upgrade station or visit the pet area |
| `Esc` | Close an open popup |

On a phone or tablet, an on-screen pad appears automatically: hold **PUSH** /
**BRAKE**, tap **◀ / ▶** to carve, **OLLIE** to jump, and **USE** near a station
or the pet area. Drag anywhere on the scene to orbit the camera.

## The loop

- Roll through **START** to arm a run and update the course meter at the top.
- Pass each checkpoint in order, then cross **FINISH**.
- A completed route grants **+1 win**, coins and XP. XP levels you up.
- Three in-world **speed stations** unlock progressively at 0 / 2 / 5 wins.
- The **pet area** opens a weighted draw: the odds printed on each card are
  exactly the weights used by the draw. Pets grant permanent speed bonuses;
  duplicates pay gems.
- The **daily drop** is a seven-day reward track. The current day can be
  claimed once per local day; the countdown runs to local midnight.

Everything that matters (resources, wins, level/XP, pets, upgrades, daily
claim state and sound settings) is saved to `localStorage` under
`brick-and-board-save-v1` and restored on refresh.

## Audio

Procedural Web Audio only. The wheel roll is a continuous filtered noise/oscillator
layer whose gain and brightness follow speed. Jump, land, collision, checkpoint,
upgrade, failed purchase, pet reveal, reward claim and UI open/close each have
their own synthesized cue. The AudioContext is created only after the first
user interaction. Volume and mute live in the top-right HUD.

## Structure

```
index.html          static HUD / start screen shell
src/main.js         game loop, physics, course, economy, camera
src/world.js        low-poly plaza, course gates, pets, stations, textures
src/skater.js       blocky skater model + animation
src/ui.js           HUD updates, modals, toasts, countdown, confetti
src/audio.js        procedural Web Audio engine
src/save.js         validated localStorage persistence + daily helpers
src/data.js         pets, odds, upgrades, daily rewards
src/styles.css      vivid toon UI
```
