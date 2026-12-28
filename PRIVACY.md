# Privacy

Slicebook has no server, no analytics and no accounts of its own, and its authors receive nothing. There are two versions.

## The version in Claude's plugin directory

It never signs in to anything and sends nothing. It writes lesson files where Claude is working, and the lesson pages do not connect to the internet. Lessons stay until you delete them. If you use NotebookLM with it, you add the source and paste the question there yourself, under your own Google account and Google's terms. What you type or paste into Claude is handled by Anthropic like any other conversation.

## The full version from GitHub

It runs on your computer and can connect to your notebooks.

**What goes to Google, and only when you ask for a lesson or a follow-up:** the video or web address, or the text of the transcript file you name; what you said you want to understand; and your questions. It goes straight to your own Google account through `notebook.googleapis.com`. Google's terms and privacy policy apply there. Slicebook adds sources to a notebook called "Slicebook lessons", or to a notebook you name. You can delete them in NotebookLM.

**What Claude sees:** the title and step names of a finished lesson, where the file is, and short answers to follow-up questions.

**What stays on your computer:** the lessons, in `slicebook-lessons` in your project; your Google sign-in and a list of the sources you added, in the plugin's data folder, readable only by you; and the client secret, in Claude Code's credential store.

**Access:** Slicebook asks Google for one permission, to use your notebooks. Ask Claude to disconnect NotebookLM to withdraw it and delete the saved sign-in, or remove it at myaccount.google.com/connections.

## Questions

https://github.com/shinytiramisu/Slicebook/issues
