<img src="plugins/slicebook/.claude-plugin/icon.png" alt="Slicebook logo" width="120">

# Slicebook

Slicebook is a Claude plugin that turns a video or a notebook into an interactive 3D lesson. You get a labelled cutaway model you can turn and take apart, a spoken walkthrough, and a short quiz.

Your own Google notebook (NotebookLM, now called Gemini Notebook) reads the source and writes the lesson. A small program on your computer builds the page. Claude only passes on the request and tells you where the page is, so a lesson uses very few Claude tokens.

## Install

There are two versions of Slicebook in this repository:

- **Full** (`plugins/slicebook`) can connect to your notebooks and do everything by itself. It runs a small program on your computer, so it needs Claude Code there.
- **Directory** (`directory/slicebook`) has no such program. You copy a question into NotebookLM and paste the reply back. This is the version for Claude's plugin directory.

To install the full version in Claude Code:

```
/plugin install slicebook --marketplace shinytiramisu/Slicebook
```

It needs Claude Code 2.1.275 or later and Node.js 20.11 or later. On an older Claude Code, run `/plugin marketplace add shinytiramisu/Slicebook` and then `/plugin install slicebook@slicebook`.

## Try it

- "I want this video in an interactive manner: https://www.youtube.com/watch?v=..."
- "Make a 3D lesson from my notebook called Cell biology. Focus on how the membrane lets things through."
- "Show me in 3D how a jet engine works."
- "In that last lesson, why does the crust fold instead of sinking?"
- "Make the mantle blue and add a step about earthquakes."

## Connect your notebooks

Google has no shared sign-in for this yet, so you make a free OAuth client of your own once. It takes about 10 minutes. Ask Claude to "connect my NotebookLM" and it walks you through it.

**No setup:** ask for "the way without setup". Claude opens a page with a question to paste into NotebookLM and a box for the reply. The page turns the reply into the lesson, with no sign-in.

## In the lesson

Press Play to have it explained. Drag to turn the model, scroll to zoom, and tap a part to read about it. "Test me" asks you to find parts and answer questions. "Save video" records the walkthrough in the browser, with captions but without the voice.

The page is a single file that works offline, so you can send it to someone.

## Limits

- Videos must be public or unlisted on YouTube and have captions. For others, give Claude a transcript file.
- Google's notebook API is in preview. It works with personal accounts, not work or school ones, and has daily and per-minute limits.
- While your Google project is in testing mode, the sign-in lasts 7 days.
- The notebook can get things wrong, and the models are simplified drawings, not to scale. Check anything that matters.

## Privacy

Slicebook has no server and collects nothing. See [PRIVACY.md](PRIVACY.md).

## For developers

Both versions share one 3D engine. Change it in `plugins/slicebook`, then run `node scripts/sync.mjs`.

`node --test tests/*.test.mjs` runs the tests. They use a stand-in for Google, so no account is needed. Lessons to look at are in `examples/`:

```
node plugins/slicebook/skills/explain-in-3d/engine/build.mjs examples/jet-engine.json jet-engine.html
```

The lesson format is described in [lesson-format.md](plugins/slicebook/skills/explain-in-3d/engine/lesson-format.md).

MIT licence. The label font is Patrick Hand (SIL Open Font License). Slicebook is not made or endorsed by Google or Anthropic.
