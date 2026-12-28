# Slicebook

Slicebook turns a video, a notebook or any topic into an interactive 3D lesson. You get a labelled cutaway model you can turn and take apart, a spoken walkthrough, and a short quiz.

For a video or web page, your own notebook in NotebookLM (now called Gemini Notebook) reads the source and writes the lesson. You copy a question into it and paste the reply back, so Claude spends very few tokens. There is nothing to set up: no API key and no sign-in.

## Try it

- "I want this video in an interactive manner: https://www.youtube.com/watch?v=..."
- "Show me in 3D how a jet engine works."
- "Make a 3D lesson about what is inside the Earth, for a complete beginner."
- "In that lesson, make the mantle blue and add a step about earthquakes."

## In the lesson

Press Play to have it explained. Drag to turn the model, scroll to zoom, and tap a part to read about it. "Test me" asks you to find parts and answer questions. "Save video" records the walkthrough in your browser, with captions but without the voice. Each lesson is one file that works offline, so you can send it to someone.

## What it runs and sends

When you ask for a lesson, Claude runs the script in `skills/explain-in-3d/engine` with Node.js. It reads the lesson and writes an HTML page. Neither the script nor the page connects to the internet, and Slicebook collects nothing. What you paste into NotebookLM goes to Google under your own account. [Privacy](https://github.com/shinytiramisu/Slicebook/blob/main/PRIVACY.md)

## Limits

- NotebookLM can read YouTube videos that are public and have captions.
- Lessons can contain mistakes, and the models are simplified drawings, not to scale. Check anything that matters.

Questions and problems: https://github.com/shinytiramisu/Slicebook/issues

MIT licence. The label font is Patrick Hand (SIL Open Font License). Slicebook is not made or endorsed by Google or Anthropic.
