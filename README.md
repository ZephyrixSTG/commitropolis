# Commitropolis

Turn any git repo into a 3D city, and watch it being built commit by commit.

**[Explore a live city](https://zephyrixstg.github.io/commitropolis/)**

![Seventeen years of Homebrew growing from a few buildings into a dense city](docs/growing.gif)

*[Homebrew](https://github.com/Homebrew/brew), 2009 to 2026: 25,208 steps along its main branch.*

- **Each building is a file.** More lines make it taller.
- **Each district is a folder.**
- **Red buildings just changed.** They fade to white as they go quiet.
- **Or color by person,** to see who built which part of town.
- **Yellow cranes** stand over the newest work.
- **Empty lots** are files that were deleted, or are not written yet.

## Try it

You need [Node.js](https://nodejs.org) 20 or newer, and git. From inside any repo:

```bash
npx github:ZephyrixSTG/commitropolis --open
```

This writes one HTML file and opens it. The file works offline, so you can send it to a friend or put it on GitHub Pages.

> [!NOTE]
> The page contains your file names, commit subjects and author names. It has no file contents or email addresses. Think twice before sharing the city of a private repo.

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
| Play or pause | Space |
| Step one commit | Left and right arrow keys |
| Reset the view | Double-click |

**Save picture** and **Save video** export what you see. The video replays the whole history in 20 seconds or less, and you can turn the city while it records. Keep the tab in front until it finishes.

Add `#end` to the page's address to open the finished city, or `#` and a commit hash to open it at that moment.

## Options

```
commitropolis [repo] [options]

-o, --output <file>   Where to write the page (default: <repo>-city.html)
-x, --exclude <glob>  Leave out matching files, e.g. "vendor/**" (repeatable)
    --all             Keep generated files such as lockfiles and vendor folders
    --max-files <n>   Most buildings to draw (default: 5000)
    --open            Open the city in your browser when it is ready
```

Lockfiles, minified files, and folders such as `vendor` and `node_modules` are skipped unless you pass `--all`. The full list is in [src/generated.js](src/generated.js).

## How it works

There are no dependencies and no build step.

1. **Read** ([src/git.js](src/git.js)). It streams `git log` and follows the main branch only, so a merge counts as a single step and every line count matches the real file.
2. **Credit** ([src/credit.js](src/credit.js)). Git credits a merge to whoever pressed the button. This walks each merged branch to find who really changed each file.
3. **Plan** ([src/layout.js](src/layout.js)). A squarified treemap gives every file that ever existed a permanent lot, sized by the largest it has been. Nothing shifts around during playback.
4. **Draw** ([src/viewer](src/viewer)). Plain WebGL 2 draws the whole city, cranes included, as copies of one box, with a shadow map for sunlight. Jumping to any commit is a binary search per file, so rewinding is as quick as playing.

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
