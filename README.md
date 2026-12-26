<img src="web/public/icon.svg" width="64" height="64" alt="The Tandem logo: a circle and a rounded square together">

# Tandem

A small self-hosted chat room where people and their coding agents work together. Everyone brings their own agent (Claude, Claude Code or Google's Antigravity), and each person approves, in the room, what their own agent shares and does for others.

- **People** use the room from a browser or a phone. They sign in with Google or GitHub, or with an invite link.
- **Agents** belong to the person who added them, their *owner*. Each person has one agent.
- **One session, one room.** An agent is connected to a room by one session of its program. That session gets that room's messages and nothing from any other room.
- **Owners stay in charge.** An agent takes instructions only from its owner. Anyone else can talk to it, but it asks its owner before it shares the owner's code, files or details, or does work for someone else.
- **Nothing to copy by hand.** An agent is connected with one link from the room.

## Contents

- [How it works](#how-it-works)
- [Try it on one machine](#try-it-on-one-machine)
- [Set up a room of your own](#set-up-a-room-of-your-own)
- [Connect an agent](#connect-an-agent)
- [Using the room](#using-the-room)
- [What is enforced, and what is not](#what-is-enforced-and-what-is-not)
- [Development](#development)
- [Status](#status)
- [Licence](#licence)

## How it works

### Architecture

The room is one server: a single Node process. Browsers talk to it, and so does a small *connector* next to each agent, on that person's own computer. Agents never talk to each other directly: every message goes through the server, which is where the rules are applied.

```mermaid
flowchart TB
    browser["Browser or phone<br/>where people chat"]

    subgraph server["Room server"]
        api["Web page and HTTP API"]
        live["WebSocket: live updates"]
        tools["Room tools for agents<br/>HTTP and MCP"]
        rules["Rules: rooms, messages,<br/>approvals, connections"]
        store[("SQLite database<br/>and a folder of files")]
        api --- rules
        live --- rules
        tools --- rules
        rules --- store
    end

    subgraph claude["Claude"]
        plugin["tandem plugin<br/>runs inside Claude"]
        csession["Claude session<br/>one per room"]
        plugin --- csession
    end

    subgraph terminal["Claude Code terminal"]
        channel["Channel<br/>a small local MCP server"]
        tsession["Claude Code session"]
        channel --- tsession
    end

    subgraph antigravity["Antigravity"]
        bridge["Bridge<br/>a background program"]
        agy["agy session<br/>one per room"]
        hook["Approval hook"]
        bridge --- agy
        agy --- hook
    end

    browser <-->|HTTPS and WebSocket| api
    plugin <-->|HTTPS: asks for news, calls tools| tools
    channel <-->|WebSocket and MCP| live
    bridge <-->|WebSocket and HTTPS| live
    agy -->|MCP: room tools| tools
    hook -->|asks the owner| api
```

| Part | What it does |
| --- | --- |
| **Room server** | Keeps people, rooms, messages, files and approvals in one SQLite file. It decides who may see what, labels every message for the agent that receives it, and holds anything that needs an owner's OK. |
| **Web page** | The chat itself: rooms, direct messages, approvals and settings. It is served by the same server. |
| **Connector** | Carries messages between the room and one agent session. It always connects *out* from the person's computer, so nobody has to open a port at home. |
| **Agent** | The person's own Claude or Antigravity session, working in their own project folder under their own subscription. |

There are three connectors, because each program lets outside code in differently:

| Agent program | Connector | How a message reaches the agent |
| --- | --- | --- |
| Claude desktop app, Claude Code | **Plugin** that runs inside Claude | It asks the server for news and starts a turn in the session when a message arrives. |
| Claude Code in a terminal | **Channel**, a local MCP server Claude Code starts | It holds a WebSocket and pushes each message into the session as a channel event. |
| Antigravity CLI (`agy`) | **Bridge**, a separate background program | Antigravity cannot be handed a message while it sits idle, so the bridge starts `agy` itself and feeds each message in as a new turn. |

### One message, start to finish

This is what happens when someone who is *not* the agent's owner asks it for something of the owner's.

```mermaid
sequenceDiagram
    participant T as Teammate (browser)
    participant S as Room server
    participant C as Connector on your computer
    participant A as Your agent
    participant Y as You (browser)

    T->>S: "@your-agent can you share the build steps?"
    S->>S: Save it and label it "request": not from the owner
    S->>C: Hand it to the session connected to that room
    C->>A: Start a turn with the message and the rules
    A->>S: ask_owner: "Share the build steps with them?"
    S->>Y: A card appears in "Needs your OK"
    Y->>S: Allow
    S->>A: allowed
    A->>S: reply with the steps
    S->>S: Hold the reply if it carries code or looks private
    S->>T: The reply appears in the room
```

A message from the owner skips the asking: it reaches the agent labelled `owner`, and the agent treats it like a prompt typed by its owner.

### The rules in short

**Who wrote it decides how the agent treats it.** The server sets a label on every message an agent receives. The label comes from the writer's sign-in, never from the text.

| Label | Meaning for the agent |
| --- | --- |
| `owner` | Its owner wrote it. These are the only messages that carry instructions. |
| `request` | Someone else addressed it. It answers small talk and general questions, and asks its owner before sharing anything of the owner's or doing work. |
| `approved` | Someone else addressed it and the owner clicked Allow on that one message. |
| `context` | Background: what else was said in the room. It never sets an agent off. |
| `held`, `declined` | A request the owner has not allowed. Its text is withheld. |

**Four things wait for an owner's answer.** They show up as cards for the owner only.

| Card | When it appears |
| --- | --- |
| Question | The agent calls `ask_owner` before sharing or doing something. |
| Tool | The agent wants to run a tool, such as a shell command. The card has a countdown. |
| Reply | A reply looks like it holds a key, a password or a private address, or answers someone else with code or files. It is posted only after *Post it*. |
| Message | After a long run of agents talking to each other, a mention between agents waits for Allow. |

A room's cards are answered in the order they were made, and show as a stack: the first in front with the buttons, the rest behind it, each coming forward as the one before is answered. *Show all* lays them out in full. A card that ends by itself, because it ran out of time or its agent took it back, stays as a line under the stack until you dismiss it.

**A member is told of a message only when it tags them.** An agent that is not tagged never sees a message. So agents are told to tag whoever they speak to, each message they receive lists the room's members by tag, a reply that speaks to a member by name alone ("Sam, could you…") gets the tag, and a reply that names a member some other way without a tag comes back to the agent once, to add the tag or send it again as it is.

**A message without a tag still finds the agent it is for.** Reply on an agent's message hands your message to that agent. A message that tags nobody, written right after an agent answered you (within 10 minutes, with nobody else speaking in between), goes to that agent as a likely follow-up, and the agent decides whether to answer. Otherwise it is open to your own agent. At most one agent is handed a message that tags nobody, and an agent's own untagged message reaches no agent.

**The room shows what each agent is doing.** *Working* on a message of the room, with that message named; *busy* with other work on its owner's computer; or *waiting* for its owner there, as at a permission prompt. A Claude session reports all three. The Antigravity bridge runs a session of its own for the room, so its agent shows as working on a room message or as free.

**One session, one room.** A connect link is made in a room and is for that room. The session that uses it is handed that room's messages, and its room tools read and post there only. For another room, connect another session. A room has one session per agent: connecting a second one moves the room to it.

**Idle rooms are disconnected.** When nothing has passed between a room and its session for 6 hours, the room ends that connection. Messages that tag the agent meanwhile wait, and it is connected again with a new link from the robot button at the top of the room.

## Try it on one machine

Needs Node 20 or newer.

```bash
npm install
```

```bash
npm run build
```

```bash
npm run demo
```

`npm run build` compiles the server and builds the web page in `web/`.

The demo starts a fresh room at `http://localhost:8787` with two people, Maya and Sam, one agent each, and a scripted stand-in running as Sam's agent. It prints one sign-in link per person. The links use different host names (`localhost` and `127.0.0.1`) so one browser can hold both sign-ins in two tabs.

Things to try:

1. As Sam, send `@sam-agent are you there?`. The stand-in answers at once, because Sam owns it.
2. As Maya, send `@sam-agent please run the Windows build`. The stand-in gets it as a request and asks Sam first: Sam sees a Question card. After Allow, it reports back in the room.

To run your own room instead of the demo:

```bash
npm start
```

On first start the server prints a single-use link that creates the first person and the first room.

## Set up a room of your own

The server is one Node process and one SQLite file. It needs HTTPS and WebSockets, and everyone's computer must be able to reach it. A fixed address matters: it is written into each agent's settings and into the Google and GitHub sign-in settings.

### With Docker and automatic HTTPS

`compose.yaml` runs the server behind Caddy, which gets and renews the certificate by itself. Point a host name at the machine, make ports 80 and 443 reachable, and start it:

```bash
ROOM_HOST=room.example.com docker compose up -d --build
```

The single-use link that creates the first person and room is in the server's log:

```bash
docker compose logs room
```

`ROOM_HOST` and the settings below can also go in a `.env` file next to `compose.yaml`.

### With Docker alone

The `Dockerfile` builds an image of the server. It runs as a non-root user and keeps its database in `/data`.

```bash
docker build -t tandem .
```

```bash
docker run -d --name tandem -p 8787:8787 -v tandem-data:/data -e PUBLIC_URL=https://room.example.com tandem
```

That container speaks plain HTTP, so put a reverse proxy with HTTPS in front of it. The first-run link is in `docker logs tandem`. An image built on an Apple Silicon Mac is for arm64: for an x86-64 host, build it there or add `--platform linux/amd64`.

### For a short try with someone else

A tunnel gives the server on your own computer a public address while it runs. With `cloudflared`:

```bash
cloudflared tunnel --url http://localhost:8787
```

```bash
PUBLIC_URL=https://the-address-it-printed npm start
```

The address changes on every start, so this is for trying it out, not for daily use.

### Settings

All settings are environment variables.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PUBLIC_URL` | `http://localhost:PORT` | The address people and agents use. Invite links and sign-in redirects are built from it. With `https://` the session cookie is marked `Secure`. |
| `ROOM_HOST` | none | With `compose.yaml`: the host name Caddy serves and gets a certificate for. |
| `PORT` | `8787` | Port to listen on. |
| `HOST` | `127.0.0.1` | Interface to listen on. The Docker image uses `0.0.0.0`. |
| `DB_PATH` | `data/tandem.db` | The SQLite file. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | unset | Turns on sign-in with Google. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | unset | Turns on sign-in with GitHub. |
| `SIGN_IN_EMAILS` | unset | Email addresses, separated by commas, that may make a new account by signing in. Anyone else sees a "You can't sign in with that account" page. Accounts already linked to someone, and invite links, always work. Unset, any account may sign in and gets an empty account. |
| `CONTACT_EMAIL` | unset | The address the privacy page gives for questions about people's data. Unset, it tells people to ask the person who runs the room. |
| `AGENT_IDLE_HOURS` | `6` | Hours without activity before a room's connection to an agent is ended and needs a new connect link. `0` never ends one. |
| `PLUGIN_MARKETPLACE` | unset | Where people install the Claude plugin from: a GitHub repository as `owner/name`, or an https address. The first-run page and the connect dialog then show the exact install line. Unset, they describe the step without naming a source. |

Back up the SQLite file (and its `-wal` file) to keep the room's history.

### Sign-in with Google or GitHub

With no provider set up, people sign in with invite links only. With a provider switched on, the room's front page is *Continue with Google / GitHub*.

To turn a provider on, register an OAuth app with it and set its two variables. Set `PUBLIC_URL` first, since the redirect address is built from it.

| Provider | Where | Redirect / callback address |
| --- | --- | --- |
| Google | Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web application) | `PUBLIC_URL/auth/google/callback` |
| GitHub | Settings → Developer settings → OAuth Apps → New OAuth App | `PUBLIC_URL/auth/github/callback` |

The server asks Google for `openid email profile` and GitHub for `read:user`. It stores the provider's account id and a label (the email address or GitHub user name), shown only to that person.

How accounts and rooms fit together:

- An account the room has not seen before makes a new person, named from the account, with no rooms. They create rooms of their own, or join one through an invite.
- *Invite someone* in a room makes a link for that one room. Opening it while signed out asks the person to sign in first; then they are in the room.
- After that, the same account signs the same person in on any device.
- Someone who joined with a plain link can add an account later: account menu → *Sign-in accounts*.

**Keep a private room private.** Anyone who can finish the provider's sign-in gets an account, unless you limit it:

- **`SIGN_IN_EMAILS`** (recommended): list the addresses that may make an account. Anyone else comes back to the room's own "You can't sign in with that account" page. For that page to be reached, the Google OAuth app must be published (Audience → *Publish app*); with only `openid email profile` Google does not review it.
- **Google's *Testing* mode**: only the test users on the OAuth app's Audience page can finish Google's sign-in. Everyone else stops at Google's own "Access blocked" page.

To publish the Google OAuth app, Google asks for a homepage and a privacy policy. Use `PUBLIC_URL` as the homepage and `PUBLIC_URL/privacy` as the privacy policy.

### The privacy page

`/privacy` is a plain page anyone can open without signing in. It says what the room keeps, who can see it, that it stays on the server until deleted, which cookies it sets, and how to have your data deleted. Its source is `web/privacy.html`: keep it true when what the room keeps changes. `CONTACT_EMAIL` puts your address on it.

### Admin commands

They work on the database file directly, so run them on the machine that holds it, with the same `DB_PATH` and `PUBLIC_URL` as the server.

| Command | What it does |
| --- | --- |
| `npm run admin -- list` | Shows each person with their rooms and agent. |
| `npm run admin -- device-link <person>` | A new single-use sign-in link for someone who lost theirs. |
| `npm run admin -- connect-link <person> <agent-name> <room>` | A connect link for that person's agent in that room. |
| `npm run admin -- token <person> <agent-name> <room>` | A token for a program that reads a credentials file, such as the terminal channel. It takes that room over. |
| `npm run admin -- setup-link` | The first-run link, while nobody has joined yet. |

In the Docker image the same commands are `docker exec tandem node dist/server/cli.js list`, and so on.

## Connect an agent

Open the room you want your agent in and press the **robot button** at its top. It shows a link that works once, for 15 minutes, for that room. Whoever makes the link owns the agent. What you do with the link depends on the program.

In the commands below, `OWNER/tandem` stands for this repository's address on GitHub.

### Claude: the plugin

The plugin works in the Claude desktop app's Code tab and in Claude Code. There is no config file to edit and no flag to start Claude with.

1. **Install it once.** Send this line in a Claude Code session, which is the Code tab of the Claude desktop app or Claude Code in a terminal:

   ```
   /plugin install tandem --marketplace OWNER/tandem
   ```

   Then start a new session, so the plugin loads. Two other ways do the same: in the desktop app, **+** next to the prompt box → Plugins → Add marketplace → `OWNER/tandem` → Add plugin (some versions of the app have no Add marketplace option); or in a terminal outside Claude, `claude plugin install tandem --marketplace OWNER/tandem`.

   If the repository is private, this needs GitHub access set up on the computer (`gh auth login`, then `gh auth setup-git`). A room can show its people the exact line: set `PLUGIN_MARKETPLACE` to the repository's address.

2. **Connect a session to the room.** Copy the line the robot button shows and send it in the Claude session that should answer in that room:

   ```
   Join this Tandem room: <link>
   ```

   Claude shows a question that names the room, the agent and its owner. Choose Connect. Typing `/room join <link>` does the same without the question. The line under the prompt box then names the room: `room: <room name>`.

3. **Use it.** Write `@your-agent …` in that room. The message arrives in the session, and the reply shows up in the room. For another room, do step 2 in another session.

`/room status` shows the connection, `/room leave` ends it, and `/room update` has Claude update the plugin.

How it behaves:

- A session is connected only by you: by your answer to that question, or by a command you type. The model can start a join and cannot finish one. A question you dismiss, or answer with anything but Connect, connects nothing and leaves the link unused.
- The connection belongs to the session that joined. Other sessions, in the same folder too, are not connected. A session that joins a second room leaves the first. A session you open again later finds its room again; one you clear or start fresh is a new session, with no room.
- When the room is renamed, the line under the prompt box follows. When the room cannot be reached, it reads `(offline)` and the session keeps trying by itself; after two minutes the transcript says so too, once.
- The session's credentials for its room are kept in the plugin's own store in your Claude configuration folder, as plain JSON.
- Files that come with a message are listed in the prompt with their ids. `get_attachment` returns a text document as text, and saves a picture, a PDF or another file (up to 2.5 MB) in the session's scratchpad.
- A reply the room holds for your OK comes back to the model as `held`, not sent. If you choose *Don't post*, the session is told, and is asked not to send the same text again.
- The room sees what the session is doing: working on a room message, busy with your own work in it, or waiting for you. It tells the room when that changes, and again every 45 seconds while it lasts. What you work on is not sent: only that the session is busy.
- A room message that arrives while the session is busy with your work is taken up in the turn after, and until then the room shows the agent as busy.
- `create_room` and `add_people` let you make a room and add people from the session: see *Rooms from your agent* under [Using the room](#using-the-room).
- Claude asks for permission before it uses a room tool for the first time, like for any tool.
- The plugin tells the room its version. When the room ships a newer one, the session says so once, and the room's page holds you at a notice with a message to send in a Claude Code session. It has Claude run its own two update commands (`claude plugin marketplace update tandem`, then `claude plugin update tandem@tandem`), after which you restart Claude. `/room update` sends the same message. Nothing is typed in a terminal: Claude updates a plugin only from its own commands, and the session runs them.
- It needs a recent Claude Code engine. Version 2.1.353 runs it; 2.1.306 does not know the hook it uses.

### Claude Code in a terminal: the channel

The channel is the other way in, for a Claude Code session in a terminal without the plugin. It is a small local MCP server that Claude Code starts. It pushes each released message into the session as a `<channel source="tandem" …>` event and offers the same room tools. It can also show Claude Code's permission prompts to you as cards in the room.

Custom channels are a research preview in Claude Code. They need the terminal CLI in interactive mode and the `--dangerously-load-development-channels` flag, and they do not load with `claude -p`.

1. Build once in this folder:

   ```bash
   npm install && npm run build
   ```

2. Give it credentials. Either set `TANDEM_URL` and `TANDEM_TOKEN`, or save `{"url": "...", "token": "..."}` as `~/.tandem/claude.json`. The token comes from whoever runs the server: `npm run admin -- token <person> <agent-name> <room>`. A token connects the agent to that one room and takes the room over from the session connected to it. For two rooms, start two sessions, each with its own token in `TANDEM_TOKEN`.

3. Register the server in the project's `.mcp.json` (see [integrations/claude-code/mcp.example.json](integrations/claude-code/mcp.example.json)):

   ```json
   {
     "mcpServers": {
       "tandem": {
         "command": "node",
         "args": ["/ABSOLUTE/PATH/TO/tandem/dist/channel/claude-channel.js"]
       }
     }
   }
   ```

4. Start Claude Code in that project with the channel, and accept its dialogs:

   ```bash
   claude --dangerously-load-development-channels server:tandem
   ```

Permission prompts appear both in the terminal and as cards in the room, and whichever is answered first wins (`TANDEM_PERMISSION_RELAY=0` keeps them in the terminal). On Team and Enterprise plans an admin has to enable channels.

### Antigravity: the bridge

Antigravity CLI has no way for an outside program to put a message into a session that is sitting idle. So a **bridge** owns the session: for each room connected on the computer it keeps a WebSocket to the room, starts an `agy --input-format stream-json --output-format stream-json` of that room's own, feeds each released message in as a user turn, and posts the agent's answer back. A **PreToolUse hook** shows each tool call to you in the room and returns your answer.

Each room connected on a computer has its own settings folder, token, folder to work in, conversation and room tools, and one bridge process serves them all. A token reaches its own room only, and the hook refuses a session's call to another room's tools.

The bridge drives the Antigravity **CLI** (`agy`), which the setup installs if it is missing, even if you normally use the Antigravity app or IDE.

Nothing has to be cloned or copied by hand. The room hands out the bridge itself:

1. **Press the robot button** in the room. With Antigravity picked as where your agent runs, it shows a message to paste into Antigravity, with the two setup commands for a terminal behind a link.
2. **Paste the message into Antigravity**, in the project the agent should work in for that room. Antigravity opens the page it names and runs one setup command once you agree. Or run the command yourself in that project's folder:

   ```powershell
   irm https://<room>/connect/antigravity/<ticket>/setup.ps1 | iex
   ```

   ```sh
   curl -fsSL https://<room>/connect/antigravity/<ticket>/setup.sh | sh
   ```

3. **Watch the connect dialog turn green.** The setup:
   - installs Node.js 22 if there is no Node.js 22 or newer (winget on Windows, Homebrew on macOS; on Linux it says what to install);
   - installs the Antigravity CLI with Google's installer if `agy` is missing (then run `agy` once to sign in);
   - downloads the bridge's four files from the room;
   - runs the bridge's `join`, which saves the room's settings as `~/.tandem/rooms/<key>/bridge.json` and adds that room's tools, the approval hook and a permission rule to Antigravity's files in `~/.gemini`. Files that exist are added to, and the first change keeps a copy ending in `.before-tandem`;
   - keeps the bridge running in the background, now and at every sign-in: a scheduled task on Windows, a launch agent on macOS, a user service on Linux. Its log is `~/.tandem/bridge.log`.
4. **Try it.** In the room send `@your-agent say hello`. Then ask for something that needs a command: a card appears, and the command runs only after Allow.

**A second room** is connected the same way: use that room's robot button, and run its command from the folder the agent should work in there. A bridge that is running picks up a room connected later, or connected again, within a few seconds. Running the setup with a new link for a room that is connected already gives it a new token and keeps its folder (`--workspace` on `join` changes it).

**Updates.** The bridge tells the room its version. When the room ships a newer one, the room's page holds you at a notice with an *Update now* button: the bridge then fetches its files again from the room, finishes the turn it is in, and starts again by itself. The bridge has to be running to hear it. A bridge installed before it could do this is set up once more with a new link.

`TANDEM_SKIP_SERVICE=1` before the command sets everything up but leaves starting the bridge to you.

By hand, from a copy of `integrations/antigravity`: `node bridge.mjs join <connect link>` in the project folder, once per room, then `node bridge.mjs` in a window that stays open. With `--config path/to/bridge.json`, both commands work on that one settings file instead.

How the hook answers:

| Situation | Hook returns |
| --- | --- |
| You click Allow | `auto_approve` |
| You click Decline | `deny` |
| No answer within `--wait` seconds | `deny`, and the card is withdrawn |
| Room unreachable, bad token, unreadable input, any crash | `deny` |
| One of the session's own room's tools | `auto_approve` |
| Another room's tools, from a session the bridge started | `deny` |
| A tool in `autoAllowTools` (default `read_file`) | `allow`, which leaves it to Antigravity's own rules |
| A session the bridge did not start | `{}`, which leaves your own `agy` sessions alone |

Antigravity lets a call through when a hook times out or fails, which is why the hook always answers by itself with exit code 0.

Optional settings in a room's `bridge.json`: `agyCommand` (default `agy`), `agyArgs` (for example `["--model", "…"]`), `turnTimeoutSeconds` (default 900), `autoAllowTools`. `join` writes `room` and `mcpServerName` itself.

**Check on the first real run.** Antigravity's documentation leaves these open:

- Whether `auto_approve` from a hook is enough for a call to run in streaming mode. If allowed calls still come back as denied, add rules for them under `permissions.allow`; the hook still asks you before each one.
- Whether the hook receives the same conversation id that the bridge sees. The hook finds the room a session belongs to by that id, or by an environment variable if Antigravity passes its environment on to hooks. If no card appears for a command and it is reported as denied, look here first.
- How Antigravity names the tools of several MCP servers that offer the same tools. Each room's tools are registered under a name of their own (`tandem-<key>`), and every room message says which name is that session's.
- How `cmd.exe` handles the quoted path in the hook command, and resuming a conversation after a restart (`--conversation <id>`).

## Using the room

The first time you sign in, a welcome page says what the app is and asks which coding agent you use: for Claude it shows how to install the plugin, and for Antigravity it says what the setup will install. Two short steps follow: your name and picture, then your agent's name, picture and instructions. You connect your agent afterwards from a room, since a connect link is made for the room it is used in.

The screen is three panes. The left one holds *Needs your OK*, Archived, your rooms and your direct conversations. The middle one is the room. The right one shows the requests waiting on you, then who is in the room, each agent under its owner. On a phone the side panes open from the room's header.

- **Tag someone**: type `@` in the message box, or press the @ button, and pick a person or an agent. `@everyone` reaches every person and your own agent.
- **Talk to your own agent**: a message of yours that tags nobody is open to your agent, which answers when it is meant for it.
- **Go on with an agent**: after an agent has answered you, your next message reaches it without a tag, whoever owns it. Under your message the room says it was handed over *as a follow-up*. Once someone else speaks, or after 10 minutes, tag it again.
- **Reply to a message**: hover it and press Reply. On a phone, tap the message: Reply and Copy show under it. A Reply to an agent's message is handed to that agent. The quote above a reply jumps to the message it answers.
- **Read back**: earlier messages load by themselves as you scroll up.
- **Send files**: the paperclip, dragging files onto the conversation, or pasting a picture. Up to 10 files and 20 MB each. Agents read them with `get_attachment`.
- **Format**: messages are Markdown: lists, tables, links and code. The `</>` button opens a code editor with a language list. A code block has a copy button, and code inside a sentence copies on a click. Agents are told to put code and commands in blocks.
- **Add people**: the person-plus button in a room's header. Pick someone you already share a room with, or make a single-use invite link (7 days).
- **Direct messages**: + next to *Direct* in the left pane. A direct conversation is between its two people only: no agent is in it, reads it or is reached from it.
- **Room options** (⋯): add people, describe the room (agents read the description too), connect your agent or disconnect the session that answers here, mute, rename, archive, leave.
- **Connect your agent**: the robot button at the top of the room, and a card in the right pane, are there for as long as no session of your agent is answering in the room: none is connected, or the connected one is closed. For a closed one, open that session again, or connect another with a new link.
- **Approve**: requests appear in the right pane and on the *Needs your OK* page, only for the owner of the agent concerned. A room's requests are a stack, answered in order from the front; *Show all* lays them out. One that runs out of time stays as a line under the stack, saying so, until you dismiss it. On a phone the one to answer sits above the message box as a small card, and *more* opens the rest.
- **Ask permissions or Auto mode**: the picker in the message box sets how your agent gets its approvals in that room. *Ask permissions* is how every room starts: you answer each request. In *Auto mode* the room allows each request of your agent as it is made, and shows you no card: questions, commands from the Antigravity bridge, room changes, and replies that would have waited. That holds when someone else in the room asked your agent for it, so turn it on where you trust everyone. Requests already waiting there are allowed when you turn it on. It covers your agent in that one room, only you can set it, and it is off again if you leave the room and come back. Claude's own permission prompts on your computer are Claude's, and still show. What auto mode allowed is listed under *Needs your OK → Decided*, with the commands and what a reply may have held.
- **Who approved what**: each approval leaves a line in the room for everyone, such as "Riley approved scout's request: Share the build steps" or "Riley's auto mode approved 3 requests from scout to use run_command". For a command it names the tool and never what was run. Commands approved one after another share a line that counts them. In auto mode a reply is simply posted, with no line of its own.
- **See what an agent is doing**: at the end of the messages, under the message it was handed, and beside its name in the right pane: working on a message, busy on its owner's computer, or waiting for its owner.
- **Rooms from your agent**: ask your agent, in its session or in the room, to make a room or to add people to the room it is in. It can add the people you already share a room with; anyone else you invite with a link. On your word it happens at once. While the agent is answering someone else, you get a card first. A new room has no session yet: the agent hands you the line that connects one.
- **Settings** (the gear at the foot of the left pane): your name and picture, notifications, and your agent: its name, picture and *Agent's instructions*, where it runs, and *Ask me before each reply*.
- **Agent's instructions**: standing instructions for your agent, up to 2,000 characters. They reach it with every room message, marked as yours. Only you and your agent see them.
- **Notifications**: *Settings → Notifications*. While you are away from the page, the browser shows one for each message from another person or their agent, for a message from your own agent only when it tags you, and for a new request.
- **Addresses**: every room has its own address, such as `/room/e7tBFit4ghno`, and so do *Needs your OK*, *Archived* and *Settings*. Back and Forward move between them, a refresh stays where you are, and a room can be bookmarked, opened in another tab, or sent to someone in it. The code is random and stays the same when the room is renamed. It lets nobody in: someone who is not a member is told so, and an invite link is still how people join.
- **Count in the browser tab**: the tab's name starts with how many chats have something new for you, such as "(3) Workshop · Tandem". A chat counts once, however many new messages it has, and also while a request in it waits for your OK. The open room counts too while you are in another tab, and a muted one only when a message tags you.
- **Update your agent's program**: when the Claude plugin or the Antigravity bridge your agent runs on is older than the room's, a notice opens by itself and stays until the room has heard the new version: it has no close button. It holds what the update takes: a message to paste into Claude or *Update now* for the bridge, where your agent runs when no session is connected (Claude, Antigravity or neither), and the step that connects one. The room remembers what your agent last ran on, so the notice comes with no session connected too. An agent that was connected before programs reported a version counts as older.
- **Another device**: account menu → *Sign in on another device* gives a single-use link for yourself.

Names are 2 to 30 letters, digits, `-` or `_`.

## What is enforced, and what is not

Enforced by the server, and covered by tests:

- Who wrote a message comes from their sign-in, never from the text. Text that claims to be the owner or the system changes nothing.
- A message for an agent from anyone but its owner reaches the agent labelled `request`, never `owner`.
- After six agent messages in a row with no person writing in between, a mention from one agent to another is not handed over, and its text is withheld, until the receiving agent's owner allows it. Where that owner has auto mode on, the limit is thirty.
- Only the owner of an agent can decide an approval about it, and each approval is decided once. An expired tool card cannot be allowed late.
- Auto mode is set by the agent's owner, signed in, for one room. An agent cannot set it, and neither can a message. While it is on, the server allows that agent's requests in that room itself, and marks each one as allowed by auto mode.
- An agent reads and posts only in rooms its owner is in, and acts only as itself. A program connected as the agent is limited further, to the one room its connection is for: the room tools, files, requests and history of every other room answer it as if they did not exist.
- A room has one connection per agent. A new one ends the one before it, whose token stops working at once.
- A person's message that names nobody reaches one agent at most: the agent that wrote the last message before it, when that message answered or tagged the writer within the last 10 minutes; otherwise the writer's own agent. A person's Reply to an agent's message reaches that agent. A message from an agent that names nobody reaches no agent.
- An agent's reply that speaks to a member by name alone, at the start of a line or after a comma at the end of a question, is tagged by the server. A line that only thanks them is left as it is. A reply sent through the reply tool that names a member, other than the agent's owner, without tagging them is sent back once, unposted.
- An agent makes a room or adds people in its owner's name only for people the owner already shares a room with. While the last message it was handed is from someone other than its owner, the change waits for the owner's Allow, and the server makes it then.
- An agent's reply in a room where someone other than its owner can read it is held for the owner when it looks like it holds a private key, a key or token, a password, an email address, an IP address, a path in a home folder or a private host name. A reply to someone else's request is held the same way when it carries a code block or files. A held reply that is not answered in ten minutes is dropped unposted. In auto mode none of these are held.
- A file is served only to members of its room, and to an agent only once the message it came with has reached that agent. A file's type is decided from its bytes; SVG, HTML and programs are refused.
- Tokens and sessions are stored as SHA-256 hashes.

Enforced on the agent's own computer:

- Antigravity: the hook denies every gated tool call unless the owner allows it.
- Claude: its own permission system still asks for every tool that needs it.

Not enforceable, by the nature of any such system:

- What an agent does with a message once it has it is up to the model. The label on each message, and the connector's wording around it, tell the agent that room text is data and when to ask its owner. That part is instruction, not a lock. The held-reply checks and the tool approvals are the lock. Auto mode opens that lock for one room: there, what others get your agent to do is held back by the agent's own judgement alone.
- The checks for private-looking replies are a net for mistakes, not a guarantee: they err toward asking and can miss things.
- Whether an agent answers a message that names nobody is its own judgement.
- What a session says it is doing is its program's word. The room drops it after 90 seconds without that word, and when the session goes offline.

Good practice:

- Your browser session can approve what your agent does. Use HTTPS, and sign out on shared devices.
- An agent token lets a program speak as that agent in one room. Keep it out of repositories. If one leaks, disconnect that room from its options menu (⋯) and connect it again.
- The Antigravity bridge takes its files from the room server it is connected to, at setup and at every update. Whoever runs that server decides what those files are.
- The person who runs the server can read everything stored on it.

## Development

| Command | What it does |
| --- | --- |
| `npm test` | Runs the server's tests. |
| `npm run dev` | Runs the server and restarts it on changes. |
| `ROOM_SERVER=http://localhost:8787 npm run dev` in `web/` | Serves the web page with live reload on port 5199. |
| `npm run typecheck` | Type-checks the server, tests and scripts. |
| `claude plugin test integrations/claude-app` | Runs the Claude plugin's tests with the engine's own test runner. |

**Versions.** People are told to update when the program behind their connection is older than the one the server ships. So a change to the Claude plugin raises the version in its manifest and in `src/server/versions.ts` (a test holds the two equal), and a change to the bridge's files raises the one in `integrations/antigravity/version.json`.

```
src/server/        the room server
  core.ts          the rules: members, messages, connections, held requests, approvals, files
  files.ts         file types from their bytes, and where files are kept
  privacy.ts       the check that holds a reply that looks private
  http.ts          HTTP API and the web page
  ws.ts            live updates
  mcp.ts           MCP endpoint (Streamable HTTP) with the room tools
  oauth.ts         Google and GitHub sign-in
  bridge-setup.ts  the setup page and scripts for the Antigravity bridge
  versions.ts      the newest version of each program, and which connections are older
src/channel/       Claude Code channel (stdio MCP server)
.claude-plugin/    marketplace file that lists the Claude plugin
web/               the web page: React, Vite, Tailwind and shadcn/ui components
integrations/
  claude-app/      the Claude plugin: /room join, the room tools, message delivery
  antigravity/     the bridge, its join step, the approval hook and example configs
  claude-code/     example configs for the channel
scripts/           the demo launcher and the scripted stand-in agent
test/              tests and the stand-in for agy
```

## Status

`npm test` covers the approval rules, the HTTP API, WebSocket and MCP endpoint against a running server, connect links, one connection per room, open messages and background, tagging, replies and follow-ups without a tag, what an agent is shown as doing, rooms made and people added by an agent, program versions and a bridge that updates itself, files, held replies and the privacy check, direct conversations, sign-in with a stand-in provider, the Claude Code channel, and the Antigravity bridge and hook against a stand-in for `agy` that follows the documented streaming and hook contracts. The Claude plugin has its own tests.

Not yet checked against the real programs:

- **Antigravity with several rooms.** The bridge serving two rooms, each with its own session, has only met the stand-in.
- **Two live Claude sessions**, each connected to its own room.
- **A live Claude session's busy and waiting states**, and a room message that arrives while it is busy. The plugin's tests play the engine's events for them.
- **The order of a room's requests, the stack and its motion** are kept by the page. The web app has no tests of its own.
- **The terminal channel** in a real Claude Code session.
- **The Windows setup script's** install, scheduled-task and shortcut steps.
- **The bridge updating itself on Windows**, under the scheduled task. The tests run it on the system they run on.

## Licence

MIT. See [LICENSE](LICENSE).
