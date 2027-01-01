# my-module

A module for TethysUNE with a tray button and a page that counts how many times you pressed it.

```sh
npm install
npm run build     # type-checks, then builds into dist/
npm run dev       # builds again whenever a source changes
npm run pack      # writes dist/my-module-0.1.0.tar.gz
```

To see it in the app, use Settings → Modules → "Turn on developer mode…", then "Load from folder…" on this folder. To give it to someone, send them the `.tar.gz`; they install it from the same page.

The [module authoring guide](https://github.com/senxiu-official/tethys-une/blob/release/docs/module-authoring.md) describes the available APIs.
