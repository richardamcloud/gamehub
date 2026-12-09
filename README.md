# ZIP – Daily Number Path Puzzle

A vanilla HTML/CSS/JavaScript number-path puzzle (no frameworks).

## Play

Open `index.html` in a browser, or from this folder:

```bash
python3 -m http.server 8765
```

Then visit http://127.0.0.1:8765/

## Files

- `index.html` – page structure
- `style.css` – layout and themes
- `game.js` – puzzle engine, daily seed, UI, localStorage

## Features

- Daily challenge (same puzzle for everyone via UTC date seed)
- Practice mode with Easy / Medium / Hard / Expert
- Drag to draw (mouse + touch), undo, reset, hint, check
- Keyboard arrow controls
- Stats, streaks, light/dark theme, sound toggle
- Progress saved in localStorage
