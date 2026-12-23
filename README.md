# JSON Compass

Find out what is wrong with your JSON, and find your way around it.

JSON Compass explains JSON errors in plain language, line by line, and shows any JSON file as a tree that you can search and edit.

![The structure of a JSON file as a tree, with the selected entry next to it](images/structure.png)

## Features

### Errors you can understand

Each syntax error is shown with its line, the text around it and what to do about it.

![Syntax errors with the line, the surrounding text and an explanation](images/errors.png)

JSON Compass also reports problems that the syntax allows: names that are defined twice, empty names, names with stray spaces, and numbers too large to be read exactly.

### Validate a file or just a selection

Select some JSON in any kind of file, such as a script, a log or a Markdown document. Right-click it and choose **Validate JSON (File or Selection)**. Line numbers are those of the file.

### Explore and edit the structure

- See the type, size and line number of every entry.
- Search names and values.
- Edit, rename, add, move, duplicate and delete entries.
- Copy the path or the value of an entry, or the whole file minified.
- Click a line number to see the entry in the text. Text and structure stay in step.

Only what you change is touched. The order, indentation, `\u` escapes and number notation of the rest stay as they were, and undo and save work as usual.

## Getting started

1. Open a `.json` or `.jsonc` file. It opens as text, as always.
2. Click the **Open in JSON Compass** button at the top right of the editor, or right-click the file in the Explorer.

To always open JSON files this way, right-click a file, choose **Open With… → Configure Default Editor** and pick **JSON Compass**.

## Commands

| Command | What it does |
|---|---|
| **Open in JSON Compass** | Shows the file as a structure |
| **Validate JSON (File or Selection)** | Checks the selected text, or else the whole file |
| **Open JSON Text Beside** | Shows the text next to the structure |
| **Copy Minified JSON** | Copies the file without line breaks, indentation and comments |

## Keyboard

| Key | In the structure |
|---|---|
| <kbd>↑</kbd> <kbd>↓</kbd> | Move |
| <kbd>→</kbd> <kbd>←</kbd> | Open and close |
| <kbd>Enter</kbd> | Edit the value |
| <kbd>F2</kbd> | Rename |

## Comments and trailing commas

They are accepted where VS Code accepts them: in `.jsonc` files and some others, such as `tsconfig.json`. Elsewhere they are reported as errors.

## Privacy

JSON Compass works entirely on your computer. It collects no data and makes no network requests.

## Feedback

Please report problems and ideas on [GitHub](https://github.com/srimeh/json-compass/issues). To build the extension yourself, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Contributors

- [Safa Rimeh](https://github.com/srimeh), author

## License

[MIT](LICENSE)
