# OpenDistrict Volume

This folder delivers the complete client update. **Do not merge this delivery branch.** Keep your game checkout on its working branch.

From the game root, run the following in Bash or Git Bash with Git and Python 3.8 or newer. Use an existing parent directory with at least 1.5 GB free for the fetch, extraction and backup. The script refuses to replace an existing `../OpenDistrict-Volume` folder.

```sh
git fetch --depth=1 origin refs/heads/assets/opendistrict-volume &&
git show FETCH_HEAD:volume-pack/unpack.py | python3 - --source git .. &&
node ../OpenDistrict-Volume/install.cjs --check
```

If you already have this folder including all parts, run `python3 volume-pack/unpack.py --source local ..` instead of fetching. If you downloaded only the script, use `python3 unpack.py --source web ..`.

The script verifies all 312,740,402 bytes before extracting 1,770 files. The expected SHA-256 is `2fdde695280019e96beeceab8ba0948d7f1415b7126765ef23153b2fd436429a`.

### Integrate on a separate working branch

Read `../OpenDistrict-Volume/README.md`. The pack targets commit `92a835c5cb131e298cea449e4c1926f7ec63a33f`. The default branch has since changed `client/src/extract/game.ts`. Compare the base file with the current game and the update before integrating the new prone actions. Preserve newer game logic and any other local changes.

If the installer reports conflicts, preserve local edits and review those paths manually. Only apply after a clean check on your working copy. Run the build and test the changes locally. Do not publish or deploy the game as part of unpacking.
