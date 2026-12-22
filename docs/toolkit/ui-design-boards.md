---
tool: `docs/design/ui/tools/open.sh <port> [board.figcraft]`, `docs/design/ui/tools/fig.py <port> <command> ['<json>']`
section: run
who: ui, art, team-lead
covers: docs/design/ui/tools/open.sh docs/design/ui/tools/fig.py
---
Opens the interface's design boards in FigCraft and drives the window from a script: read a part's size and colours, add a page, build a screen from the kit, export a picture. Needs FigCraft on the PATH or named in `FIGCRAFT`. `open.sh` keeps running until the window closes, so start it in the background, and give each window its own port. `docs/design/ui/README.md` has the steps for people and for agents, and says which file wins when two disagree.
