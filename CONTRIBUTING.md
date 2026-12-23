# Contributing

You need [Node.js](https://nodejs.org) 24 or newer.

```sh
npm install
npm test
npm run typecheck
npm run package    # builds json-compass-<version>.vsix (downloads the packaging tool the first time)
```

Install the result with `code --install-extension json-compass-<version>.vsix --force`.

## Layout

```
src/extension/   runs in VS Code: editor, commands, comparison, Problems panel
src/webview/     the pages of the editor and the comparison (React)
src/shared/      JSON model, checks, fixes, layout, comparison, and the messages between the two
tests/           Vitest tests
images/          icon and screenshots
```

## Release

1. Raise `version` in `package.json` and describe the changes in `CHANGELOG.md`.
2. Commit and push. The Marketplace page loads its screenshots from GitHub.
3. Run `npm run package` and upload the `.vsix` at <https://marketplace.visualstudio.com/manage>.
