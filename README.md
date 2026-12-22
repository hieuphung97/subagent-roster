# Subagent Roster

Run Claude Code subagents on your other Claude and ChatGPT accounts.

Subagent Roster is a plugin for Claude Code. Your main session stays on the account you opened it with. Subagents run on the extra accounts you add, so their work uses those accounts' limits. When an account reaches its usage limit, the subagent goes on with the same work on your next account. A subagent can also run on Codex, with a GPT model, through your ChatGPT sign-in.

It runs on macOS, in Claude Code in the terminal and in the Claude desktop app.

## What you need

- A Mac.
- Claude Code, installed with its own installer.
- One extra Claude subscription account or more, for Claude subagents.
- The Codex CLI, installed and signed in, for Codex subagents.

## Install

In a terminal:

```
claude plugin marketplace add https://github.com/hieuphung97/subagent-roster.git
claude plugin install subagent-roster@subagent-roster --scope user
```

Use the user scope, so that the Claude desktop app sees the plugin too. Then open Claude Code.

On a Mac that never ran `git`, the first command asks to install the Command Line Tools. Accept, wait for the install to end, then run the command again.

In the Claude desktop app: click the + beside the prompt, then Plugins. Choose Add marketplace and paste the full URL: `https://github.com/hieuphung97/subagent-roster.git`. Then choose Add plugin and pick `subagent-roster`.

## Use

1. **Add your accounts.** In Claude Code, type `/roster` and open **Accounts**. Under Claude or ChatGPT, choose **+ Add account…**. A browser tab opens. Sign in there to the account you want to add. Do this once for each account. The account your Codex CLI is signed in to is already in the list, as **System default**.
2. **Choose which subagents use them.** Open **Settings** and set **Mode**:
   - **Native subagents** (the default): Claude Code's subagents run as before. Only a subagent you ask for uses your accounts. Ask Claude for "a pooled agent" or for "a Codex agent".
   - **Pool**: every subagent that Claude Code starts runs on your extra Claude accounts.
3. **Work in Bypass permissions or Auto mode.** A subagent on your extra Claude accounts starts only there.
4. **See what runs.** `/roster` shows your accounts, the subagents that run, and each move from one account to the next.

Accounts are used in the order of the list. **Move up** and **Move down** change the order. **Turn off** keeps an account in the list and out of use.

## Update

Turn on auto-update once: in Claude Code, run `/plugin`, open Marketplaces, choose `subagent-roster`, and enable auto-update. If auto-update is not there, update by hand with the commands below. Without auto-update, nothing tells you that a new version exists.

To update by hand:

```
claude plugin marketplace update subagent-roster
claude plugin update subagent-roster@subagent-roster
```

An update never changes a running session. It takes full effect when you restart Claude Code.

## Remove

First, in `/roster`, open **Accounts**. Turn off and remove each account you added. This signs it out.

Then, in a terminal:

```
claude plugin uninstall subagent-roster@subagent-roster
claude plugin marketplace remove subagent-roster
```

The uninstall leaves these files and folders of Subagent Roster. You can delete them after you close Claude Code:

- `~/Library/Application Support/subagent-roster`
- `~/Library/Caches/subagent-roster`
- `~/.claude/plugins/cache/subagent-roster`
- `~/.claude/plugins/store/subagent-roster_subagent-roster-*.json`

## Limits

- macOS only.
- Bypass permissions and Auto are the supported modes. Manual, accept edits, plan mode and Claude Code's sandbox are not supported yet.
- Outside Bypass permissions, a Codex subagent that reaches a usage limit is not moved to your next account. Its turn fails with Codex's message. A new Codex subagent is placed as usual: Roster passes over an account while it is marked as at its limit for that subagent's model.
- In Auto mode a subagent on your extra accounts does not ask you anything. When Auto blocks an action, the subagent's view says so, and it goes on without that action.
- Your own subscription accounts only. An API key is refused.
- A Claude Code installed with npm or Homebrew is not found. Use Claude Code's own installer.
- The pane shows how much of each account's limit is used and when it resets, as last read. A number can be a minute or two old. An account that is switched off is not read.
- The header of a Codex subagent's own view, Claude Code's `/tasks` list and its cost label can show a Claude model's name for a Codex subagent. The work still runs on Codex.
- The default model and effort in Settings are shown and not applied yet.
- In Pool mode, a Workflow's subagents do not run.
- Codex can spend the credits you turned on for a ChatGPT account past its plan's limit. Subagent Roster shows that credits are on and does not stop the spending.
- If you reopen a session, its subagents that still run on your accounts are cut off.
- In the Claude desktop app, type `/roster` in full. It is not in the list of suggestions.

## Licence

Apache-2.0. See `LICENSE`. Third-party licences are in `THIRD-PARTY-NOTICES`.

Subagent Roster is not affiliated with Anthropic or OpenAI.

Version 0.12.0, from source commit `4e31d594c7ed5b6002f99fc73661c17313ad42fa`. See `SOURCE`.
