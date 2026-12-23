figex
=================

Export icons from Figma as SVG files, an SVG sprite and TypeScript or PHP types.

[![NPM version](https://img.shields.io/npm/v/@cli107/figex.svg?style=flat-square)](https://www.npmjs.com/package/@cli107/figex)
[![GitHub license](https://img.shields.io/github/license/4746/figex)](https://github.com/4746/figex/blob/main/LICENSE)

Designers keep icons in Figma, and one command brings them to your project:

- **SVG files** for every icon, sorted into folders
- **One SVG sprite**, where icons take the text color through `currentColor`
- **Types with icon names** for TypeScript and PHP, so a typo in a name is caught early
- **Stable output**: an icon that did not change in Figma gives the same SVG

```
✔ Found 279 icons in Figma [2s]
✔ Rendered icons in Figma [1s]
⠼ Downloading icons ████████████░░░░░░░░░░░░ 144/279
```

<!-- toc -->
* [Quick start](#quick-start)
* [Configuration](#configuration)
* [Naming icons in Figma](#naming-icons-in-figma)
* [Using the icons](#using-the-icons)
* [Troubleshooting](#troubleshooting)
* [Commands](#commands)
* [License](#license)
<!-- tocstop -->

# Quick start

You need Node.js 24 or newer.

**1. Install the package**

```sh
npm install --save-dev @cli107/figex
```

**2. Create the config**

```sh
npx figex make:config
```

This creates `.figex.config.json` in the current folder.

**3. Connect your Figma file**

- **Token.** In Figma, open Settings → Security → Personal access tokens and create a token that can read file content (`file_content:read`).
- **File id.** Take it from the file URL: `https://www.figma.com/design/<fileId>/...`
- **Page and frames.** Set the page name and list the frames with icons, see [Configuration](#configuration).

Do not commit the token. Pass it with an environment variable instead of the config:

```sh
FIGMA_PERSONAL_TOKEN=figd_... npx figex sync
```

In PowerShell:

```powershell
$env:FIGMA_PERSONAL_TOKEN = "figd_..."; npx figex sync
```

**4. Export the icons**

```sh
npx figex sync
```

> **Warning**
> Every export deletes the whole content of the project folders (`path`) and writes the icons again.
> Use separate folders and do not keep other files there. If a download fails, the existing icons stay untouched.

# Configuration

The config is stored in `.figex.config.json`:

```json
{
  "$schema": "./node_modules/@cli107/figex/figex.schema.json",
  "designSystem": {
    "projects": {
      "ui": {
        "path": "src/assets/icons/ui",
        "prefix": "ui"
      },
      "brand/logos": {
        "path": "src/assets/icons/logos",
        "prefix": "logo",
        "skipSprite": true
      }
    }
  },
  "fileId": "...",
  "page": "icons",
  "removeFromName": "Icon=",
  "nameExportType": "TIcon",
  "pathFileType": "src/icons.ts",
  "pathFileSprite": "public/sprite-icons.svg"
}
```

`$schema` gives autocomplete, descriptions and validation in the editor. Configs created with `figex make:config` already have it.

## Projects

Each key in `designSystem.projects` is the name of a Figma frame on the page. Use a slash for nested frames: `brand/logos` is the frame `logos` inside `brand`. Direct children of the frame are exported as icons.

| Option | Required | Description |
|---|---|---|
| `path` | yes | Folder for the SVG files. **Its content is deleted on every export.** |
| `prefix` | yes | Prefix of icon names in the sprite and types: `ui` gives `ui.user` |
| `skipSprite` | no | Only save the SVG files, without adding them to the sprite and types |

## Options

| Option | Flag | Environment variable | Description |
|---|---|---|---|
| `personalToken` | `--token` | `FIGMA_PERSONAL_TOKEN` | Figma personal access token |
| `fileId` | `--fileId` | `FIGMA_FILE_ID` | Figma file id |
| `page` | `--page` | `FIGMA_PAGE` | Figma page with the icons |
| `removeFromName` | | | Text to remove from icon names, for example `Icon=` |
| `maxIconsPerRequest` | | | How many icons Figma renders in one request, 300 by default. Set a lower value if Figma often fails to render icons in time |
| `pathFileSprite` | `--pathFileSprite` | | Path to the sprite, may contain `{hash}` |
| `pathFileType` | `--pathFileType` | | Path to the types: a type for `.ts`, an enum for `.php` |
| `pathFileTypeTS` | `--pathFileTypeTS` | | Path to the TypeScript types, to generate both languages |
| `pathFileTypePHP` | `--pathFileTypePHP` | | Path to the PHP enum, to generate both languages |
| `nameExportType` | `--nameExportType` | | Name of the type or enum |
| `prefixExportType` | `--prefixExportType` | | Used instead of `nameExportType`: `Icon` gives `TIcon` in `pathFileTypeTS` and `EIcon` in `pathFileTypePHP` and `pathFileType` |
| `phpNamespace` | `--phpNamespace` | | Namespace of the PHP enum |
| `phpUse` | `--phpUse` | | Full name of a trait to use in the PHP enum |

A flag takes precedence over an environment variable, and both take precedence over the config. The sprite and types are generated only if their paths are set.

# Naming icons in Figma

| In Figma | Result |
|---|---|
| `user` | `user.svg`, `ui.user` in the sprite and types |
| `Icon=user` | `user.svg`, if `removeFromName` is `Icon=` |
| `arrow/left` | `arrow-left.svg`: slashes are replaced with dashes |
| `google/raw` | `google.svg` with its original colors, **not** added to the sprite and types |
| two icons `user` in one frame | The second one becomes `user-duplicate-name1`, with a warning |
| a hidden icon | Not exported |

Use lowercase latin letters, digits, `-` and `_`. Other names are exported with a warning.

## Colors

- **SVG files** keep the colors from Figma.
- **In the sprite**, all colors are replaced with `currentColor`, so icons take the color of the text. Masks keep their colors.

This means that multicolor icons, such as logos, become one color in the sprite. Add `/raw` to the name of such an icon, or set `skipSprite` for the whole project, and use the SVG files directly.

# Using the icons

## Sprite

The id of an icon is `prefix.name`:

```html
<svg width="24" height="24" style="color: tomato">
  <use href="/sprite-icons.svg#ui.arrow-left"></use>
</svg>
```

The sprite must be served from the same origin as the page, browsers do not load it from another domain.

## TypeScript

The generated file:

```typescript
export const SVG_BUILD_VERSION = "..."

export type TIcon = 'ui.arrow-left'
  | 'ui.user';

export type TIconOrString  = TIcon | string;

export type TIconOrNever  = TIcon | never;
```

For example, a React component that accepts only existing icons:

```tsx
import type {TIcon} from './icons'

export const Icon = ({name, size = 24}: {name: TIcon, size?: number}) => (
  <svg width={size} height={size} aria-hidden="true">
    <use href={`/sprite-icons.svg#${name}`}/>
  </svg>
)
```

## PHP

With `prefixExportType` set to `Icon`, `pathFileTypePHP` gives an enum:

```php
namespace App\Enums;

use App\Traits\IconHelpers;

enum EIcon: string
{
    use IconHelpers;

    case UiArrowLeft = 'ui.arrow-left';
    case UiUser = 'ui.user';

    public static function version(): string
    {
        return SVG_BUILD_VERSION;
    }
}
```

## Browser cache

There are two ways to make browsers load a new sprite:

- **`{hash}` in the name.** `public/sprite-{hash}.svg` gets a new name only when the icons change. Old files are not deleted.
- **`SVG_BUILD_VERSION`.** Add it to the URL: `/sprite-icons.svg?v=${SVG_BUILD_VERSION}`. It changes on every export.

# Troubleshooting

| Message | What to do |
|---|---|
| `Please pass FIGMA_PERSONAL_TOKEN...` | Set the token with `--token`, the environment variable or the config |
| `Page cannot be found '...'` | Check `page`, it must match the page name in Figma exactly |
| `Can't find (...) Frame on this page` | Check the keys in `designSystem.projects`, use a slash for nested frames |
| `Figma could not render the icon [...]` | Check that the icon is not empty or too complex. Large exports are split into smaller requests automatically |
| `Failed to download the icon [...]` | A network error, run the export again. Existing icons were not changed |
| `Duplicate icon name: ...` | Rename one of the icons in Figma |
| `Incorrect icon name: [...]` | Use lowercase latin letters, digits, `-` and `_` |

# Commands

<!-- commands -->
* [`figex help [COMMAND]`](#figex-help-command)
* [`figex make:config`](#figex-makeconfig)
* [`figex sync`](#figex-sync)

## `figex help [COMMAND]`

Display help for figex.

```
USAGE
  $ figex help [COMMAND...] [-n]

ARGUMENTS
  [COMMAND...]  Command to show help for.

FLAGS
  -n, --nested-commands  Include all nested commands in the output.

DESCRIPTION
  Display help for figex.
```

_See code: [@oclif/plugin-help](https://github.com/oclif/plugin-help/blob/7.0.16/src/commands/help.ts)_

## `figex make:config`

Create .figex.config.json in the current folder

```
USAGE
  $ figex make:config

DESCRIPTION
  Create .figex.config.json in the current folder

EXAMPLES
  $ figex make:config
```

_See code: [src/commands/make/config.ts](https://github.com/4746/figex/blob/v2.0.0-beta.2/src/commands/make/config.ts)_

## `figex sync`

Download icons from Figma and generate the svg sprite and types

```
USAGE
  $ figex sync [--fileId <value>] [--nameExportType <value>] [--page <value>] [--pathFileSprite <value>]
    [--pathFileType <value>] [--pathFileTypePHP <value>] [--pathFileTypeTS <value>] [--phpNamespace <value>] [--phpUse
    <value>] [--prefixExportType <value>] [--showResultTable] [--silent] [--token <value>]

FLAGS
  --fileId=<value>            [env: FIGMA_FILE_ID] Figma file id, from the file URL
  --nameExportType=<value>    Name of the generated type or enum
  --page=<value>              [env: FIGMA_PAGE] Figma page with the icons
  --pathFileSprite=<value>    Path to the svg sprite, may contain {hash}
  --pathFileType=<value>      Path to the generated types, .ts or .php
  --pathFileTypePHP=<value>   Path to the generated PHP enum
  --pathFileTypeTS=<value>    Path to the generated TypeScript type
  --phpNamespace=<value>      Namespace of the PHP enum
  --phpUse=<value>            Full name of a trait to use in the PHP enum
  --prefixExportType=<value>  Base name of the types: Icon gives TIcon and EIcon
  --showResultTable           Print a table of the icons added to the sprite
  --silent                    Do not show the progress
  --token=<value>             [env: FIGMA_PERSONAL_TOKEN] Figma personal access token

DESCRIPTION
  Download icons from Figma and generate the svg sprite and types

EXAMPLES
  Export icons using .figex.config.json

    $ figex sync

  Use another Figma page and print the exported icons

    $ figex sync --page="icons v2" --showResultTable

  Add a hash of the content to the sprite name

    $ figex sync --pathFileSprite="public/sprite-{hash}.svg"
```

_See code: [src/commands/sync.ts](https://github.com/4746/figex/blob/v2.0.0-beta.2/src/commands/sync.ts)_
<!-- commandsstop -->

# License

[MIT](LICENSE)
