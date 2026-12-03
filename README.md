# Subagent Roster 0.1.0

Subagent Roster runs Claude Code subagents on your own extra Claude and ChatGPT accounts.
A small local helper, the broker, runs them. It ships inside this plugin.

Source commit: `ffa50d7f231411cdcb9ea0e507ebab4df0212dbd`. See `SOURCE`.

## Install

In a terminal:

```
claude plugin marketplace add https://github.com/hieuphung97/subagent-roster.git
claude plugin install subagent-roster@subagent-roster --scope user
```

Use the user scope, so that the Claude desktop app sees the plugin too.
Then open Claude Code. The plugin starts its broker by itself.

On a Mac that never ran `git`, the first command asks to install the Command Line Tools.
Accept, wait for the install to end, then run the command again.

In the Claude desktop app: click the + beside the prompt, then Plugins.
Choose Add marketplace and paste the full URL: `https://github.com/hieuphung97/subagent-roster.git`.
Then choose Add plugin and pick `subagent-roster`.

## Update

Turn on auto-update for this marketplace once: in Claude Code, run `/plugin`, open Marketplaces, choose `subagent-roster`, and enable auto-update.
Auto-update is set per marketplace.

To update by hand:

```
claude plugin marketplace update subagent-roster
claude plugin update subagent-roster@subagent-roster
```

An update never changes a running session. It takes full effect when you restart Claude Code.

## Uninstall

```
claude plugin uninstall subagent-roster@subagent-roster
claude plugin marketplace remove subagent-roster
```

## Limits

- The approval relay works only in bypass mode on Claude Code 2.1.332.
- Way H, and a set effort, do not work in auto mode.
- Without auto-update, nothing tells you that a new version exists.
- If you reopen the parent session, its running pooled agents are cut off.

## Licence

Apache-2.0. See `LICENSE`. The broker's third-party licences are in `THIRD-PARTY-NOTICES`.
