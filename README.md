<img src="docs/readme/hero.svg" alt="ENDFIELD FOR HERDR: your coding agents, as a squad of operators. The layout drawn as a schematic, with Needs input, Generating, Finished and Field tested stickers." width="100%">

<p align="center">
  <a href="https://herdr.dev"><img src="docs/readme/button-herdr.svg" alt="A layout for Herdr" height="36"></a>
  <a href="LICENSE"><img src="docs/readme/button-license.svg" alt="License: MIT" height="36"></a>
  <a href="docs/SETUP.md"><img src="docs/readme/button-setup.svg" alt="Setup guide" height="36"></a>
  <a href="https://github.com/Kaiz404/herdr-endfield/issues"><img src="docs/readme/button-bug.svg" alt="Report a bug" height="36"></a>
</p>

<p align="center">
  A layout for the <a href="https://herdr.dev">Herdr</a> desktop app in the style of <i>Arknights: Endfield</i>'s interface.<br>
  Your coding agents become a squad of operators. Each has a portrait, a callsign and a status you can read at a glance.<br>
  Paper chrome, ink terminal cards, and one acid yellow that means "you, here, now".
</p>

<img src="docs/readme/screenshot-squads.png" alt="Endfield running a demo fleet: squads of Claude, Codex, Cursor, OpenCode and Gemini agents in the sidebar, three pinned as Needs input, and a generating agent's pane" width="100%">

<sub>※ A real window running <a href="scripts/demo-fleet.mjs"><code>scripts/demo-fleet.mjs</code></a>, without the optional portraits.</sub>

<br>

<a name="quick-start"></a>
<img src="docs/readme/section-01-start.svg" alt="//QUICK START, section 01" width="100%">

<img src="docs/readme/banner-install.svg" alt="Install: Node 18+, Git and Herdr" width="100%">

<sub>※ You need Herdr, Node.js 18 or newer, and Git. The portraits also need Python 3 with Pillow.</sub>

<table>
<tr>
<td width="120"><img src="docs/readme/chip-install.svg" alt="Install" width="112"></td>
<td>

```sh
git clone https://github.com/Kaiz404/herdr-endfield
cd herdr-endfield
node scripts/install.mjs
```

</td>
</tr>
<tr>
<td><img src="docs/readme/chip-switch.svg" alt="Switch" width="112"></td>
<td><code>herdr-app do layout.switch --name endfield</code></td>
</tr>
<tr>
<td><img src="docs/readme/chip-portraits.svg" alt="Portraits" width="112"></td>
<td><code>node scripts/fetch-operators.mjs --accept</code> downloads the official operator art onto your machine, for your own use. Leave it out to use the layout with program icons instead.</td>
</tr>
<tr>
<td><img src="docs/readme/chip-undo.svg" alt="Undo" width="112"></td>
<td>Every piece has a check and an undo step in <a href="docs/SETUP.md"><b>docs/SETUP.md</b></a>: the layout, the portraits, which operator each agent gets, sounds, the Claude Code statusline and theme, the PowerShell prompt, Dispatch and Comms, chat actions, Archive and Resume, arranging squads, several Claude accounts, the home base, updating, uninstall, troubleshooting, and what data the skin keeps.</td>
</tr>
</table>

> [!NOTE]
> Model, context, background task and sub-agent details are for Claude Code. Other agents show their status, program and task.

<br>

<img src="docs/readme/section-02-features.svg" alt="//FIELD KIT, section 02" width="100%">

<img src="docs/readme/banner-squad.svg" alt="Squads: one squad per space" width="100%">

<img src="docs/readme/stickers.svg" alt="The four status stickers: Generating, Needs input, Finished, Field tested" width="100%">

<img src="docs/readme/sub-sidebar.svg" alt="Squad sidebar" width="100%">

| Feature | What you get |
| --- | --- |
| **Squads** | The sidebar groups your agents by project, one squad per space. With the optional portraits, each agent is drawn as one of 36 operators, cast by its model: a stronger model draws a stronger operator, and sibling sub-agents draw different ones. The portrait is on the row, and the callsign, such as `PERLICA`, is on the session panel. See [Casting](docs/CASTING.md). |
| **Rows you can read at a glance** | The program (`CLAUDE`, `CODEX`) or the sub-agent type (`POTETO-AGENT`, `EXPLORE`), then model and effort, run time, background tasks, a status word, and the task with a context gauge. The status is Generating, Waiting, Needs input, Finished, Idle or Error. Waiting means the turn ended but background work it started still runs. Idle agents fold to one line. |
| **Sub-agents** | They hang under the agent that started them: the running ones first, then **+N earlier** for the finished ones. |
| **Arrange squads** | Drag a squad to reorder it, and the others slide aside to show where it lands. In Tab order, drag a chat within its squad. Double-click a squad's name to rename it, and right-click its header for a menu. |
| **Linked agents** | In Priority order, drag one Claude Code agent onto another to link the two. They show side by side, joined by a blue rail. Each idle one gets a note to coordinate through Claude Code's cross-session messaging. A busy one gets **Send note** on its card for later. |
| **Spaces that fold** | The chevron in the Spaces header folds Spaces to its header, so Squads gets the height. Endfield remembers the fold. |

<img src="docs/readme/sub-panels.svg" alt="Panels and panes" width="100%">

| Feature | What you get |
| --- | --- |
| **Session panel** | Hover an agent or a sub-agent: context, tool calls, background tasks, its last action and any question it is waiting on. Right-click the row to keep it open. Its buttons rename the chat or change its model, effort or mode. Each one keeps the exact command one click away and runs it only when you confirm. |
| **Move and dock chats** | Drag an agent row onto another squad's header to move the chat there, or out into the work area to split it beside the current pane. A tab dragged down out of the tab strip docks the same way. Drop zones show where it lands, and the program keeps running. |
| **Transcript pane** | One pane for a Claude Code sub-agent, with a box to send it a follow-up through its parent. |
| **Needs-input banner** | It shows the agent's question, with **Answer** and **Later**. A finished agent gets a short **Finished** slip. |
| **Archive and Resume** | Archive ends a chat and keeps its transcript. Resume opens it again in a new tab. Archive squad does this for every chat in a squad, then closes its space. |
| **Light and night** | Two appearances that follow your system, and original sounds. |

<img src="docs/readme/sub-command.svg" alt="Command: Dispatch, Report, Comms" width="100%">

| Feature | What you get |
| --- | --- |
| **Dispatch** | Send a task to a running agent or start a new one. The exact command is one click away before it runs. |
| **Comms** | What you sent, and what agents told each other. |
| **Report** | One screen with every squad, sortable by status, rate, context and turn. |
| **Usage limits** | Your Claude 5-hour and weekly use, and the time to reset, in the footer. They come from the Claude Code statusline. |
| **Home base** | New spaces open in your workspace folder (`Projects` in your home folder, if it exists), so an agent you start there works inside that folder instead of your whole home folder. |

<br>

<img src="docs/readme/section-03-extras.svg" alt="//EXTRAS, section 03" width="100%">

<table>
<tr>
<td width="120"><img src="docs/readme/chip-portraits.svg" alt="Portraits" width="112"></td>
<td>Official operator portraits, fetched onto your machine. Or build a pack from your own art. See <a href="art-pack/README.md"><b>art-pack</b></a>.</td>
</tr>
<tr>
<td><img src="docs/readme/chip-statusline.svg" alt="Statusline" width="112"></td>
<td>A Claude Code statusline in the same style. See <a href="extras/claude-statusline/README.md"><b>extras/claude-statusline</b></a>.</td>
</tr>
<tr>
<td><img src="docs/readme/chip-prompt.svg" alt="Prompt" width="112"></td>
<td>A PowerShell prompt. See <a href="extras/powershell-prompt/README.md"><b>extras/powershell-prompt</b></a>.</td>
</tr>
</table>

<img src="docs/readme/sub-docs.svg" alt="Field manuals" width="100%">

| Document | Covers |
| --- | --- |
| [**docs/SETUP.md**](docs/SETUP.md) | Install, configure, uninstall and troubleshoot. |
| [**docs/CASTING.md**](docs/CASTING.md) | Which operator each agent gets. |
| [**RECIPE.md**](RECIPE.md) | The full design brief, region by region. |
| [**CONTRIBUTING.md**](CONTRIBUTING.md) | The dev loop and the design rules. |
| [**ROADMAP.md**](ROADMAP.md) / [**CHANGELOG.md**](CHANGELOG.md) | What's next, and what changed. |

<br>

<img src="docs/readme/section-04-credits.svg" alt="//CREDITS, section 04" width="100%">

<table>
<tr>
<td width="120"><img src="docs/readme/chip-made-by.svg" alt="Made by" width="112"></td>
<td><a href="https://github.com/Kaiz404">Kaiz404</a></td>
</tr>
<tr>
<td><img src="docs/readme/chip-inspired-by.svg" alt="Inspired by" width="112"></td>
<td><i>Arknights: Endfield</i>'s interface, and the README of <a href="https://github.com/DDDuoDuo/EndfieldHUD">EndfieldHUD</a> by DDDuoDuo.</td>
</tr>
<tr>
<td><img src="docs/readme/chip-license.svg" alt="License" width="112"></td>
<td>Code is <a href="LICENSE">MIT-licensed</a>. The bundled font is under the SIL Open Font License. See <a href="THIRD_PARTY.md">THIRD_PARTY.md</a>.</td>
</tr>
<tr>
<td><img src="docs/readme/chip-legal.svg" alt="Legal" width="112"></td>
<td>Unofficial fan project. Not affiliated with, endorsed by or sponsored by Hypergryph, Gryphline or the Herdr project. This repo contains no official art, logos or assets. The screenshot shows program tiles, and every other panel on this page is drawn by <a href="docs/readme/make_panels.py"><code>docs/readme/make_panels.py</code></a>. See the <a href="https://endfield.gryphline.com/en-us/news/4497">fan content guidelines</a>.</td>
</tr>
</table>

<br>

<img src="docs/readme/signoff.svg" alt="END OF TRANSMISSION. SEE YOU IN THE FIELD, ENDMINISTRATOR." width="100%">

<a href="https://github.com/Kaiz404/herdr-endfield/issues"><img src="docs/readme/footer.svg" alt="[ REPORT A BUG ]" width="100%"></a>
