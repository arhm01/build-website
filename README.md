# build-website

A Claude skill that designs and builds complete, animated marketing websites.
It interviews first (the copy, then colours and style, then the animations, shown in a live
gallery), builds a fast static site with no dependencies, checks it in the browser and hands
it over ready to deploy.

## Install

Clone into your personal skills folder so every Claude Code project can use it:

```bash
git clone https://github.com/arhm01/build-website.git ~/.claude/skills/build-website
```

Then ask Claude for a website, or type `/build-website`.

To update later:

```bash
git -C ~/.claude/skills/build-website pull
```

For the Claude desktop app's skill list, zip this folder as `build-website.skill` and add it there.

## What is inside

| Path | What it is |
|---|---|
| `SKILL.md` | The workflow: set up, interview, plan, build, verify, hand over |
| `references/animation-menu.md` | 30 animations in plain language, three packs, how to recommend |
| `references/animation-recipes.md` | The HTML for each animation and the rules that keep motion smooth |
| `references/design-directions.md` | Five looks with ready colour and font tokens |
| `references/copywriting.md` | How to write the copy; which pages and sections a site needs |
| `assets/starter/` | The site template: Python build script, partials, `site.css`, `motion.css`, `motion.js` |
| `assets/gallery/index.html` | Live demo of every animation |
| `scripts/new_site.py` | Starts a new site project from the starter |
| `scripts/site-probe.js` | Lists the animations, fonts and colours of any reference site |

## See the animations

```bash
python3 -m http.server 4410 --directory assets
```

Then open http://localhost:4410/gallery/ (add `?accent=E2481F&dark=1` to try a brand colour or a dark theme).
