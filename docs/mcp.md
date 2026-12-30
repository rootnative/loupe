# The MCP server and the skill

`loupe mcp` serves each loupe command as an MCP tool, over stdin and stdout.
The [package README](../packages/loupe/README.md#the-mcp-server) shows how
to add it to your client.

## adb

When adb isn't on your `PATH`, set `ANDROID_HOME` in the server's `env`.
loupe uses the adb server on port 5037, or on the port in
`ANDROID_ADB_SERVER_PORT`: set it in the server's `env` too, or in your
shell for the CLI. When an adb call times out, the message says how to move
to a second adb server. The agent can then give the port of that server as
`adbPort` in each call, with no reconnect of the loupe server.

With more than one device, set `ANDROID_SERIAL`, or let the agent give
`device` in each call.

## A new version

The server loads loupe's code once, when it starts. When that code changes
on disk after the start, for example after a global install of a new
version, each tool result says so in an extra text block. Reconnect the
server to run the new code. On an iOS simulator, the server then starts no
new runner: a runner that old code starts can wait minutes and fail. A
runner that already runs still works.

With no version, `npx` runs the newest loupe, or the one in your project's
dependencies. To stay on one version, give it after the package name:
`npx -y @rootnative/loupe@<version> mcp`.

## One call at a time

The server runs one call at a time, because two touches at the same time
lose events. A sweep sends its progress, and a cancelled call stops at a
safe point. `screenshot` and `sweep` also give their images in the result.

An image and a `ui` tree cost many tokens. When a script reads the file and
the agent doesn't, give `fileOnly` with `out`: `screenshot` then gives no
image, and `ui` gives the number of nodes in place of the tree.

## Two servers on one device

Each agent with its own loupe server can use the same device, and each one
then changes the screen of the other: the app in front, the orientation,
the theme and RTL. A check can then pass or fail on the screen of the other
agent.

A server records its last call on each device in loupe's state folder.
When another server that still runs used the device of a call in the last
10 minutes, the tool result says so in an extra text block. The block names
the process of that server, its last command, and how long ago it ran. The
call itself still runs. Give each agent its own device, or let one agent
finish first.

A later release will refuse such a call with an error, in place of the
note. That will be a breaking change, and its notes will say how to share
a device on purpose.

Only servers have such a record. A call of the CLI is a new process each
time, so loupe can't tell two agents on the CLI apart, and gives no such
note there. Two servers with different `LOUPE_STATE_DIR` folders don't see
each other.

## The skill

`skills/loupe/SKILL.md` tells your agent how to use loupe: the workflow, the
rules, and what to do for each error. It also tells the agent to ask you
before it starts an emulator or opens an app.

The server serves the skill, so your agent gets the skill of the server's
version, in each project:

- A client with the MCP skills extension loads it as a skill. In Claude
  Code, [where it supports MCP skills](https://code.claude.com/docs/en/mcp#use-skills-from-mcp-servers),
  that's `loupe:loupe`.
- In another client, the server's instructions tell the agent to read the
  skill from the server, as the resource `skill://loupe/SKILL.md`.

An agent that reads neither gets the skill from a copy in its skills
folder. For Claude Code with npm:

```sh
npm install --save-dev @rootnative/loupe
mkdir -p .claude/skills
cp -R node_modules/@rootnative/loupe/skills/loupe .claude/skills/
```

With pnpm, install it with `pnpm add -D @rootnative/loupe`. With Yarn,
install it with `yarn add -D @rootnative/loupe`. The copy reads the skill
from `node_modules`. When you pin a version for the server, install the
same version here, so that the skill matches the server.
