# JSON Compass

Find out what is wrong with your JSON, and find your way around it.

JSON Compass explains JSON errors in plain language and fixes them with one click. It shows any JSON file as a tree that you can search and edit, and compares two files by what they contain.

![The structure of a JSON file as a tree, with the selected entry next to it](images/structure.png)

## Features

### Errors you can understand, and fix

Each syntax error is shown with its line, the text around it and what to do about it. Where the solution is clear, a **Fix** button does it for you: missing or extra commas, wrong quotes, `True` and `None`, unclosed brackets and more. **Fix all** repairs them in one go, and undo brings the text back.

![Syntax errors with the line, the surrounding text, an explanation and a Fix button](images/errors.png)

JSON Compass also reports problems that the syntax allows: names that are defined twice, empty names, names with stray spaces, and numbers too large to be read exactly.

### Compare two files

See what really differs between two JSON files, such as the settings of two environments. Formatting, the order of names and the way numbers are written don't count. Items of a list are recognised by their id or name, even when they moved.

![Two JSON files compared, with changed, added and removed entries](images/compare.png)

Select two files in the Explorer, right-click them and choose **Compare JSON Files…**, or use the **Compare** button in JSON Compass. The order of lists is ignored at first; a switch makes it count.

### Validate, format, minify and sort

These work on a whole file or just on a selection, in any kind of file: a script, a log, a Markdown document. Right-click in the editor and open the **JSON Compass** menu.

- **Validate** finds errors and tells you their line in the file.
- **Format** puts one entry on each line.
- **Minify** removes line breaks, indentation and comments.
- **Sort keys** sorts the names in every object. Comments move along with their entry, and lists keep their order.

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
| **Fix JSON Errors (File or Selection)** | Applies every fix that is clear |
| **Format JSON (File or Selection)** | Puts one entry on each line |
| **Minify JSON (File or Selection)** | Removes line breaks, indentation and comments |
| **Sort JSON Keys (File or Selection)** | Sorts the names in every object |
| **Compare JSON Files…** | Shows what differs between two files |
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
