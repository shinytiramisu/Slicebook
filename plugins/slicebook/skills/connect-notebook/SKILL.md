---
name: connect-notebook
description: Set up or fix the connection between Slicebook and the user's Google notebooks (NotebookLM, now called Gemini Notebook). Use when the user wants to connect or disconnect NotebookLM, or when a Slicebook tool says that sign-in is not set up, has run out or was refused.
---

# Connect a Google notebook

Google lets an app in only through an OAuth client, so each user makes a free one of their own. It works with personal Google accounts, not with work or school accounts yet. Never ask for the client secret, a code or a token in the chat: the user types them into the plugin settings.

## Set up once
Give the user these steps:
1. Open notebook.google.com once with the account to use.
2. In console.cloud.google.com, create a project. In APIs & Services > Library, find the Gemini Notebook API (notebook.googleapis.com) and enable it.
3. In Google Auth Platform, fill in the app name and email, choose External, and add their own address under Audience > Test users. Under Data access, add the scope `https://www.googleapis.com/auth/notebook`.
4. Under Clients, create a client of type **Desktop app**. Copy its ID and secret.
5. In Claude Code, run `/plugin configure slicebook` and paste both. Then restart Claude Code.

After that, call `connect_notebook`. The sign-in opens in the browser. Google warns that the app is not verified, which is expected because it is the user's own project.

## When it stops working
- "Has run out": Google ends sign-ins after 7 days while the project is in testing mode. Call `connect_notebook` again. To stop it, the user can choose Publish app under Audience.
- "Not switched on": step 2 was skipped, or needs another minute.
- "Cancelled, or not on the test users list": add the address under Audience > Test users.
- To remove access: `disconnect_notebook`.
