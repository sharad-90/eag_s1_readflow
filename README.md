# ReadFlow — Reading Enhancement & Speed Reader

A 100% local, zero-backend Manifest V3 Chrome extension for distraction-free reading, RSVP speed reading with Optimal Recognition Point (ORP) highlighting, Focus Line & Bionic Reading modes, typography/theme customization, progress tracking, and local comprehension quizzes.

## Load in Chrome (Developer Mode)

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `/Users/chandrasingh/Documents/eagv4/s2-readflow`.
3. Click the **ReadFlow** toolbar icon to open the Side Panel, or press `Alt+Shift+R` on any article to toggle the distraction-free reader overlay.

## Features

- **Distraction-Free Reader Overlay (Shadow DOM):** Extracts clean article content and renders it in an isolated overlay with **Light**, **Sepia**, **Dark**, and **High-Contrast** themes.
- **Typography Controls:** Customize font family (Serif, Sans, Wide/Dyslexia-Friendly, Mono), font size, line height, column width, and text alignment — live-synced and persisted locally.
- **RSVP Speed Reading:** Single-word rapid display with crimson ORP focus-letter alignment, adjustable WPM (`150–900`), smart punctuation pauses, and sentence-jump navigation (available both in the Side Panel and full-screen overlay).
- **Focus Line & Bionic Reading:** Spotlight one paragraph at a time (`↑`/`↓` or `j`/`k`) and toggle Bionic bold-prefix word emphasis.
- **Comprehension Quiz & Library:** Auto-generates local multiple-choice comprehension checks from the active article and tracks reading progress, saved articles, and total words read.

## Run Tests

```bash
node --test tests/readflow.test.mjs
```
