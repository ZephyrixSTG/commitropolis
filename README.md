# Commitropolis

Turn any git repo into a 3D city, and watch it being built commit by commit.

**[Explore a live city](https://zephyrixstg.github.io/commitropolis/)**

![Seventeen years of Homebrew growing from a few buildings into a dense city](docs/growing.gif)

*[Homebrew](https://github.com/Homebrew/brew), 2009 to 2026: 25,208 steps along its main branch.*

- **Each building is a file.** More lines make it taller.
- **Each district is a folder.**
- **Red buildings just changed.** They fade to white as they go quiet.
- **Or color by person,** to see who built which part of town.
- **Or color by issues,** to see which files needed the most fixes, using real GitHub issues.
- **Yellow cranes** stand over the newest work.
- **Empty lots** are files that were deleted, or are not written yet.

## Try it

You need [Node.js](https://nodejs.org) 20 or newer, and git. From inside any repo:

```bash
npx github:ZephyrixSTG/commitropolis --open
```

This writes one HTML file and opens it. The file works offline, so you can send it to a friend or put it on GitHub Pages. It needs a browser from 2023 or later.

> [!NOTE]
> The page contains your file names, commit subjects and author names, plus issue titles if you use `--issues`. It has no file contents or email addresses. Think twice before sharing the city of a private repo.

![The same city colored by the person who last changed each file](docs/people.jpg)

## Getting around

| To | Do this |
| --- | --- |
| Turn the city | Drag |
| Slide it | Right-drag, or hold Shift and drag |
| Zoom | Scroll or pinch |
| See a file's story | Click its building |
| Find a file | Press `/` and type part of its name |
| Pick out one person | Color by People, then click their name |
| Read the issues fixed in a file | Color by Issues, then click a building |
| Play or pause | Space |
| Step one commit | Left and right arrow keys |
| Reset the view | Double-click |

**Save picture** and **Save video** export what you see. The video replays the whole history in 20 seconds or less, and you can turn the city while it records. Keep the tab in front until it finishes.

Add `#end` to the page's address to open the finished city, or `#` and a commit hash to open it at that moment.

## Options

```
commitropolis [repo] [options]

-o, --output <file>   Where to write the page (default: <repo>-city.html)
-n, --name <text>     Title of the city (default: the repo's folder name)
-x, --exclude <glob>  Leave out matching files, e.g. "vendor/**" (repeatable)
    --all             Keep generated files such as lockfiles and vendor folders
    --issues          Show which files GitHub issues were fixed in (goes online)
    --max-files <n>   Most buildings to draw (default: 5000)
    --open            Open the city in your browser when it is ready
-v, --version         Show the version
-h, --help            Show this help
```

Lockfiles, minified files, and folders such as `vendor` and `node_modules` are skipped unless you pass `--all`. The full list is in [src/generated.js](src/generated.js).

## See where the problems were

```bash
npx github:ZephyrixSTG/commitropolis --issues --open
```

![Homebrew colored by how many GitHub issues were fixed in each file](docs/issues.jpg)

This looks up the repo's closed issues on GitHub and matches each one to the files that changed when it was fixed. Click a building to read its issues, with links. Without `--issues`, Commitropolis never goes online.

An issue is matched when a merged pull request or a commit says so, for example "Fixes #12". As a check, here is how often an issue closed within a day of the fix it was matched to, which the matching itself never looks at:

| Project | Issues matched | Closed within a day |
| --- | --- | --- |
| Homebrew | 1,019 | 96.5% |
| Vue | 1,092 | 97.1% |
| Flask | 122 | 97.5% |

Some things to know when reading it:

- It counts issues fixed, which is not the same as bugs. Known feature requests are left out, but many projects do not label their issues.
- A fix often touches files that were not at fault, such as tests. Documentation, and changes to more than 25 files, are not counted.
- Busy files collect more issues. A dark building is a place to look, not proof of bad code.
- Issues linked by hand on GitHub, without words like "Fixes #12", are missed.

Without a login, GitHub allows 10 searches a minute, so a big project can take a few minutes. Set `GITHUB_TOKEN` to go faster, or to read a private repo. The token is only sent to GitHub, and is never saved in the page.

## How it works

There are no dependencies and no build step.

1. **Read** ([src/git.js](src/git.js)). It streams `git log` and follows the main branch only, so a merge counts as a single step and every line count matches the real file.
2. **Credit** ([src/credit.js](src/credit.js)). Git credits a merge to whoever pressed the button. This walks each merged branch to find who really changed each file.
3. **Plan** ([src/layout.js](src/layout.js)). A squarified treemap gives every file that ever existed a permanent lot, sized by the largest it has been. Nothing shifts around during playback.
4. **Link** ([src/issues.js](src/issues.js)), only with `--issues`. It ignores any fix dated before its issue was opened, because projects that moved to a new repo have old commits whose issue numbers mean something else.
5. **Draw** ([src/viewer](src/viewer)). Plain WebGL 2 draws the whole city, cranes included, as copies of one box, with a shadow map for sunlight. Jumping to any commit is a binary search per file, so rewinding is as quick as playing.

Heights use the square root of the line count. Otherwise one huge file would tower over everything else.

## Publish the live demo

The [demo workflow](.github/workflows/demo.yml) builds Homebrew's city and puts it on GitHub Pages after every push to `main`. In a fork, turn it on under Settings > Pages by choosing GitHub Actions as the source.

## Develop

```bash
npm test
node bin/commitropolis.js path/to/repo --open
```

## License

[MIT](LICENSE)
