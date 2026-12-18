# Delegatto

A new UI/UX experience for Claude Code on Windows. Every project in one list, every conversation a click away, and no terminal required.

![Delegatto with a chat open: projects grouped into Starred, a named group, Today, This week and This month on the left; Claude's thoughts, tool calls, a table and code in the middle; the project's files on the right](.github/assets/chat.png)

> Delegatto is an independent, unofficial project with no connection to Anthropic. Anthropic doesn't make, sponsor, endorse, or support it. Claude and Claude Code are trademarks of Anthropic.

## Features

- Every project and chat in one list, found automatically, with favorites, groups, custom names and icons
- Split view, with two, three or four chats side by side that you can drag to rearrange, and save to open again in one click
- Chats under Remote Control on your other PCs, listed in Delegatto and opened there as claude.ai's own page. A project can have Remote Control come back on by itself after Delegatto restarts (experimental: turn it on in Settings > Experimental)
- Claude designs beside the chat: pick one from your claude.ai account and have Claude build it in your project, or make one with `/design` or `/visual-designer` and watch it change as Claude works, in the same window or popped out with the chat. Collapse it and it stays at the side of every chat in that project (experimental: turn it on in Settings > Experimental)
- Group chats, where Claude agents working in different projects hand work to each other when you @-tag them (experimental: turn it on in Settings > Experimental)
- Combine a project's chats into one: Claude writes and checks notes from the others, and a word-for-word copy is kept before they're deleted
- Live replies, with Claude's thinking, tool calls and subagents as they happen
- Search across every conversation you've ever had (Ctrl+K)
- Skills, slash commands, `@` file mentions and `!` shell commands, typed anywhere in a message
- Per-project settings: model, effort, permission mode, whether thoughts and tool calls show, next-prompt suggestions, extra folders, and Claude Code's own settings for just that project
- Permission, plan and question cards you answer with a click
- Project syncing across your PCs through a private GitHub repo you own, encrypted
- Project backup and restore, plus a cleanup screen for Claude Code's history
- Shows your plan usage, or your API cost and tokens, with an optional spending cap
- A warning before you send a key or password in a message, with a button to save it as an environment variable and send its name instead
- Theme it to your liking: built-in themes including a Terminal look, your own colors and fonts, and themes you can import and share
- Pin messages, rewind a chat, fork it, or ask side questions with `/btw` in a panel beside the chat
- Desktop notifications, quiet hours and a system tray mode
- Works alongside Claude in the terminal, and shows its messages as they arrive
- Edit `CLAUDE.md`, memory, MCP servers, hooks, plugins (with a short list of recommended ones) and Claude Code settings from the app

## Screenshots

Click one to see it full size.

<table>
  <tr>
    <td align="center"><a href=".github/assets/chat-compact.png"><img src=".github/assets/chat-compact.png" width="116" alt="The chat in compact mode"></a><br><sub>Compact mode</sub></td>
    <td align="center"><a href=".github/assets/split-2.png"><img src=".github/assets/split-2.png" width="116" alt="Split view with two chats"></a><br><sub>Two chats</sub></td>
    <td align="center"><a href=".github/assets/split-3.png"><img src=".github/assets/split-3.png" width="116" alt="Split view with three chats"></a><br><sub>Three chats</sub></td>
    <td align="center"><a href=".github/assets/split-4.png"><img src=".github/assets/split-4.png" width="116" alt="Split view with four chats in a grid"></a><br><sub>Four chats</sub></td>
    <td align="center"><a href=".github/assets/group-chat.png"><img src=".github/assets/group-chat.png" width="116" alt="A group chat where agents in three projects hand work to each other"></a><br><sub>Group chat</sub></td>
    <td align="center"><a href=".github/assets/settings.png"><img src=".github/assets/settings.png" width="116" alt="The Appearance page of Settings, open over a chat"></a><br><sub>Settings</sub></td>
  </tr>
</table>

## Getting started

1. Install [Claude Code](https://docs.claude.com/en/docs/claude-code) and sign in. Your chats run through it, on your own plan or API key.
2. Download Delegatto from the [Releases page](https://github.com/niftiest/Delegatto/releases): **Setup** to install it, or **Portable** to run it as a single file.
3. Open it. Your projects and chats appear on their own.

Runs on Windows 10 and 11.

> The first time you run it, Windows may say "Windows protected your PC" because Delegatto isn't signed with a certificate yet. Click **More info**, then **Run anyway**.

## Additional notes

- Your data stays on your PC. Delegatto has no account, no tracking and no server of its own. It only goes online to check GitHub for new versions, and to sync projects if you turn that on (or to make AI images, if you add your own image-service key). Claude Code itself talks to Anthropic as it always does.
- Chats from claude.ai or the Claude desktop app aren't stored on your PC, so they don't appear.

## For developers

Delegatto is open source. To run it from source, you'll need Node.js 22 or newer:

```
npm install
npm run dev
```

## License

[MIT](LICENSE)
