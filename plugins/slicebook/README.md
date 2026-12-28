# Slicebook

Turns a video or a notebook into an interactive 3D lesson: a labelled cutaway model you can turn and take apart, a spoken walkthrough, and a short quiz. Your own Google notebook (NotebookLM, now called Gemini Notebook) reads the source and writes the lesson, and a small program on your computer builds the page, so Claude spends very few tokens.

Install:

```
/plugin install slicebook --marketplace shinytiramisu/notebooklm
```

Try:

- "I want this video in an interactive manner: https://www.youtube.com/watch?v=..."
- "Make a 3D lesson from my notebook called Cell biology."
- "Show me in 3D how a jet engine works."

Ask Claude to "connect my NotebookLM" to set up the Google sign-in once, or ask for "the way without setup" to copy and paste instead. It needs Node.js 20.11 or later.

It sends the address or transcript you give it, and your questions, to your own Google account and nowhere else. [Full guide](https://github.com/shinytiramisu/notebooklm) and [privacy](https://github.com/shinytiramisu/notebooklm/blob/main/PRIVACY.md).
