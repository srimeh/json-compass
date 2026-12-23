# JSON Compass

Find out what is wrong with your JSON, and find your way around it.

JSON Compass explains JSON errors in plain language and fixes them with one click. It shows any JSON file as a tree that you can search and edit, and compares two files by what they contain.

![The structure of a JSON file as a tree, with the selected entry next to it](images/structure.png)

## Features

### Errors you can understand, and fix

Each syntax error is shown with its line, the text around it and what to do about it. Where the solution is clear, a **Fix** button does it for you: missing or extra commas, wrong quotes, `True` and `None`, unclosed brackets and more. **Fix all** repairs them in one go, and undo brings the text back.

![Syntax errors with the line, the surrounding text, an explanation and a Fix button](images/errors.png)

JSON Compass also reports problems that the syntax allows: names that are defined twice, empty names, names with stray spaces, and numbers too large to be read exactly.

### Check a file against its schema

A JSON schema says what a file may contain: which names are required, which type a value has, which values are allowed. If your file has one, JSON Compass marks every entry that doesn't match, says why, and lists all of them behind the counter at the top.

![A product file with warnings next to the entries that don't match its schema](images/schema.png)

Link a file to its schema with `$schema`:

```json
{
  "$schema": "./product.schema.json",
  "name": "Rain jacket",
  "currency": "YEN"
}
```

And in `product.schema.json`, next to it:

```json
{
  "type": "object",
  "required": ["name", "price"],
  "properties": {
    "$schema": { "type": "string" },
    "name": { "type": "string" },
    "price": { "type": "number" },
    "currency": { "enum": ["EUR", "USD", "GBP"] }
  },
  "additionalProperties": false
}
```

This reports that `price` is missing and that `YEN` is not accepted. With `"additionalProperties": false`, names that the schema doesn't list are reported too, which catches typing mistakes.

VS Code does the checking. It already knows the schemas of many common files, such as `package.json`, and you can assign others to your files with the `json.schemas` setting.

### Compare two files

See what really differs between two JSON files, such as the settings of two environments. Formatting, the order of names and the way numbers are written don't count. Items of a list are recognised by their id or name, even when they moved.

![Two JSON files compared, with changed, added and removed entries](images/compare.png)

Select two files in the Explorer, right-click them and choose **Compare JSON Files…**, or use the **Compare** button in JSON Compass. The order of lists is ignored at first; a switch makes it count.

Use the arrows to copy a value, or a whole branch, from one file to the other. Only that place changes, in the layout of the file it goes to. Nothing is saved until you click **Save**, and **Undo** takes back the last copy.

### JSON inside text

Some files hold more JSON as text, such as `"{\"a\": 1}"`. Click **Open** next to such a value to see it as a structure, search it, fix it and edit it like any other file, several levels deep if need be. It stays text in the file, with the right escapes.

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

| Key | In a comparison |
|---|---|
| <kbd>↑</kbd> <kbd>↓</kbd> | Move |
| <kbd>Alt</kbd>+<kbd>→</kbd> <kbd>Alt</kbd>+<kbd>←</kbd> | Copy to the right or the left |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd> | Undo the last copy |

## Comments and trailing commas

They are accepted where VS Code accepts them: in `.jsonc` files and some others, such as `tsconfig.json`. Elsewhere they are reported as errors.

## Privacy

JSON Compass works entirely on your computer. It collects no data and makes no network requests. VS Code itself may download the schema a file refers to.

## Feedback

Please report problems and ideas on [GitHub](https://github.com/srimeh/json-compass/issues). To build the extension yourself, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Contributors

- [Safa Rimeh](https://github.com/srimeh), author

## License

[MIT](LICENSE)
