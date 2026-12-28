# Privacy

Slicebook runs on your computer. It has no server, no analytics and no accounts of its own, and its authors receive nothing.

**What goes to Google, and only when you ask for a lesson or a follow-up:** the video or web address, or the text of the transcript file you name; what you said you want to understand; and your questions. It goes straight to your own Google account through `notebook.googleapis.com`. Google's terms and privacy policy apply there. Slicebook adds sources to a notebook called "Slicebook lessons", or to a notebook you name. You can delete them in NotebookLM.

**What Claude sees:** the title and step names of a finished lesson, where the file is, and short answers to follow-up questions.

**What stays on your computer:** the lessons, in `slicebook-lessons` in your project; your Google sign-in and a list of the sources you added, in the plugin's data folder, readable only by you; and the client secret, in Claude Code's credential store.

**Access:** Slicebook asks Google for one permission, to use your notebooks. Ask Claude to disconnect NotebookLM to withdraw it and delete the saved sign-in, or remove it at myaccount.google.com/connections.

Questions: https://github.com/shinytiramisu/notebooklm/issues
