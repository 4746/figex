import {Command, Flags, Interfaces} from '@oclif/core'
import chalk from "chalk";
import {readJson} from "fs-extra/esm";
import {Listr, ListrTask, PRESET_TIMER} from "listr2";
import fs from "node:fs";
import path from "node:path";

import {getBuildVersion} from "../lib/build-version.js";
import {CONFIG_FILE_NAME, DEFAULT_MAX_ICONS_PER_REQUEST} from "../lib/constants.js";
import {getDocument} from "../lib/document.js";
import {IFigmaDefaultConf} from "../lib/entities/conf.js";
import {IFigmaIconType} from "../lib/entities/icons.js";
import {TakeSvgCtxTask} from "../lib/entities/take/svg.js";
import {downloadAllIcons, downloadListIcons} from "../lib/icons.js";
import {createSvgSprite, createSvgTypes} from "../lib/svg.js";

type SyncTask = Parameters<ListrTask<TakeSvgCtxTask>['task']>[1];

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

const relativePath = (file: string) => path.relative(process.cwd(), file).replaceAll('\\', '/');

const progressBar = (done: number, total: number, width = 24) => {
  const filled = Math.round(done / total * width);
  return `${chalk.cyan('█'.repeat(filled))}${chalk.dim('░'.repeat(width - filled))} ${done}/${total}`;
};

/*
 * node --loader ts-node/esm ./bin/dev sync
 * node --loader ts-node/esm ./bin/dev sync --help
 * node --esm --loader ts-node/esm ./bin/dev sync --help
 */
export default class Sync extends Command {
  static description = 'Download icons from Figma and generate the svg sprite and types'

  static examples = [
    {
      command: '<%= config.bin %> <%= command.id %>',
      description: 'Export icons using .figex.config.json',
    },
    {
      command: '<%= config.bin %> <%= command.id %> --page="icons v2" --showResultTable',
      description: 'Use another Figma page and print the exported icons',
    },
    {
      command: '<%= config.bin %> <%= command.id %> --pathFileSprite="public/sprite-{hash}.svg"',
      description: 'Add a hash of the content to the sprite name',
    },
  ]

  static flags = {
    fileId: Flags.string({description: 'Figma file id, from the file URL',  env: 'FIGMA_FILE_ID', requiredOrDefaulted: false}),
    nameExportType: Flags.string({description: 'Name of the generated type or enum', requiredOrDefaulted: false}),
    page: Flags.string({description: 'Figma page with the icons', env: 'FIGMA_PAGE', requiredOrDefaulted: false}),
    pathFileSprite: Flags.string({description: 'Path to the svg sprite, may contain {hash}', requiredOrDefaulted: false}),
    pathFileType: Flags.string({description: 'Path to the generated types, .ts or .php', requiredOrDefaulted: false}),
    pathFileTypePHP: Flags.string({description: 'Path to the generated PHP enum', requiredOrDefaulted: false}),
    pathFileTypeTS: Flags.string({description: 'Path to the generated TypeScript type', requiredOrDefaulted: false}),
    phpNamespace: Flags.string({description: 'Namespace of the PHP enum', requiredOrDefaulted: false}),
    phpUse: Flags.string({description: 'Full name of a trait to use in the PHP enum', requiredOrDefaulted: false}),
    prefixExportType: Flags.string({description: 'Base name of the types: Icon gives TIcon and EIcon', requiredOrDefaulted: false}),
    showResultTable: Flags.boolean({default: false, description: 'Print a table of the icons added to the sprite', required: false}),
    silent: Flags.boolean({default: false, description: 'Do not show the progress', required: false}),
    token: Flags.string({description: 'Figma personal access token', env: 'FIGMA_PERSONAL_TOKEN', requiredOrDefaulted: false})
  }

  private conf: IFigmaDefaultConf;
  private fileId: string;
  private maxIconsPerRequest: number;
  private nameExportType: string;
  private page: string;
  private pathFileSprite: string;
  /**
   * The path to the typing file
   */
  private pathFileType: string;
  private pathFileTypePHP: string;
  private pathFileTypeTS: string;
  private phpNamespace: string;
  private phpUse: string;
  private prefixExportType: string;
  private showResultTable: boolean;
  private silent: boolean;

  private taskCreatingTypingFile = async (ctx: TakeSvgCtxTask, task: SyncTask)=> {
    const p = {
      buildVersion: getBuildVersion(this.config.pjson.version),
      nameExportType: this.nameExportType,
      names: ctx.typeIcons.map(v => v.typeName).sort(),
      pathFileType: null,
      phpNamespace: this.phpNamespace,
      phpUse: this.phpUse,
    }

    if (this.pathFileType) {
      await createSvgTypes({
        ...p,
        nameExportType: this.prefixExportType ? `E${this.prefixExportType}` : this.nameExportType,
        pathFileType: this.pathFileType,
      });
    }

    if (this.pathFileTypeTS) {
      await createSvgTypes({
        ...p,
        nameExportType: this.prefixExportType ? `T${this.prefixExportType}` : this.nameExportType,
        pathFileType: this.pathFileTypeTS,
      });
    }

    if (this.pathFileTypePHP) {
      await createSvgTypes({
        ...p,
        nameExportType: this.prefixExportType ? `E${this.prefixExportType}` : this.nameExportType,
        pathFileType: this.pathFileTypePHP,
      });
    }

    const files = [this.pathFileType, this.pathFileTypeTS, this.pathFileTypePHP].filter(Boolean);
    task.title = `Saved types to ${files.map((file) => relativePath(file)).join(', ')}`;
  }

  private taskDownloadAllSvg = async (ctx: TakeSvgCtxTask, task: SyncTask)=> {
    const total = ctx.icons.length;

    ctx.typeIcons = await downloadAllIcons({
      icons: ctx.icons,
      onProgress(done) {
        // Without a terminal every update would be a new line in the log
        if (process.stdout.isTTY) {
          task.title = `Downloading icons ${progressBar(done, total)}`;
        }
      },
      projects: Object.values(this.conf.designSystem.projects),
    })

    task.title = `Downloaded ${plural(total, 'icon')}`;
  }

  private taskGettingFigmaFile = async (ctx: TakeSvgCtxTask, task: SyncTask) => {
    ctx.fileId = this.fileId;

    ctx.icons = await getDocument({
      designSystem: this.conf.designSystem,
      fileId: this.fileId,
      page: this.page,
      personalToken: this.token,
      removeFromName: this.conf.removeFromName,
    })

    task.title = `Found ${plural(ctx.icons.length, 'icon')} in Figma`;
  }

  private taskGettingSvgUrls = async (ctx: TakeSvgCtxTask, task: SyncTask)=> {
    ctx.icons = await downloadListIcons({
      fileId: this.fileId,
      icons: ctx.icons,
      maxIconsPerRequest: this.maxIconsPerRequest,
      personalToken: this.token
    })

    task.title = 'Rendered icons in Figma';
  }

  private taskSaveSvgSprite = async (ctx: TakeSvgCtxTask, task: SyncTask) => {
    ctx.pathSvgSprite = await createSvgSprite({
      pathFileSprite: this.pathFileSprite,
      typeIcons: ctx.typeIcons
    });

    const {size} = await fs.promises.stat(ctx.pathSvgSprite);
    task.title = `Saved sprite to ${relativePath(ctx.pathSvgSprite)} (${plural(ctx.typeIcons.length, 'icon')}, ${(size / 1024).toFixed(1)} KiB)`;
  }

  private token: string;

  public async run(): Promise<void> {
    const {flags} = await this.parse(Sync)

    await this.readConfig();
    this.validateConfig(flags);

    const tasks = new Listr<TakeSvgCtxTask>([
      {
        task: this.taskGettingFigmaFile,
        title: 'Reading the Figma file'
      },
      {
        skip: (ctx) => !ctx?.icons,
        task: this.taskGettingSvgUrls,
        title: 'Rendering icons in Figma'
      },
      {
        skip: (ctx) => !ctx?.icons,
        task: this.taskDownloadAllSvg,
        title: 'Downloading icons'
      },
      {
        skip: () => !this.pathFileType && !this.pathFileTypeTS && !this.pathFileTypePHP && 'Types are not saved: no path in the config',
        task: this.taskCreatingTypingFile,
        title: 'Saving types'
      },
      {
        skip: () => !this.pathFileSprite && 'Sprite is not saved: no path in the config',
        task: this.taskSaveSvgSprite,
        title: 'Saving sprite'
      }
    ], {
      concurrent: false,
      exitOnError: true,
      fallbackRendererOptions: {timer: PRESET_TIMER},
      // Modern Windows terminals support unicode, but are not always detected
      forceUnicode: true,
      rendererOptions: {timer: PRESET_TIMER},
      silentRendererCondition: this.silent
    });

    const ctx = await tasks.run();

    if (ctx.typeIcons && !this.silent && this.showResultTable) {
      this.printResultTable(ctx.typeIcons);
    }

    this.log(chalk.green(`Done!`))
  }

  private printResultTable(items: IFigmaIconType[]) {
    const rows = [
      ['Id', 'Type name', 'Name', 'Size'],
      ...items.map((item, index) => [`${index + 1}`, item.typeName, item.name, item.size]),
    ];
    const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));

    for (const row of rows) {
      this.log(row.map((cell, column) => cell.padEnd(widths[column])).join('  ').trimEnd());
    }
  }

  /**
   * Reads the configuration file and stores it in the `conf` property.
   *
   * @throws {Error} Throws an error if the configuration file cannot be read.
   * @return {Promise<void>} A promise that resolves when the configuration file is successfully read.
   */
  private async readConfig(): Promise<void>
  {
    this.conf = await readJson(path.join(process.cwd(), CONFIG_FILE_NAME));

    if (!this.conf) {
      throw new Error(chalk.red(`Error read config [${CONFIG_FILE_NAME}]`));
    }
  }

  private validateConfig(flags: Interfaces.ParserOutput['flags'])
  {
    this.token = flags.token ?? this.conf.personalToken;
    if (!this.token) {
      throw new Error(chalk.red(`Please pass FIGMA_PERSONAL_TOKEN to this script and re-run`));
    }

    this.fileId = flags?.fileId ?? this.conf.fileId;
    if (!this.fileId) {
      throw new Error(chalk.red(`Please pass fileId to this script and re-run`));
    }

    this.page = flags?.page ?? this.conf.page;
    if (!this.page) {
      throw new Error(chalk.red(`Please pass page to this script and re-run`));
    }

    this.maxIconsPerRequest = this.conf.maxIconsPerRequest ?? DEFAULT_MAX_ICONS_PER_REQUEST;
    if (!Number.isInteger(this.maxIconsPerRequest) || this.maxIconsPerRequest < 1) {
      throw new Error(chalk.red(`maxIconsPerRequest must be a positive integer, check ${CONFIG_FILE_NAME}`));
    }

    this.nameExportType = flags?.nameExportType ?? this.conf.nameExportType;
    this.prefixExportType = flags?.prefixExportType ?? this.conf.prefixExportType;
    this.phpNamespace = flags?.phpNamespace ?? this.conf.phpNamespace;
    this.phpUse = flags?.phpUse ?? this.conf.phpUse;
    this.silent = flags.silent;
    this.showResultTable = flags.showResultTable;

    this.pathFileType = flags?.pathFileType ?? this.conf.pathFileType;
    if (this.pathFileType) {
      this.pathFileType = path.join(process.cwd(), this.pathFileType);
    }

    this.pathFileTypeTS = flags?.pathFileTypeTS ?? this.conf.pathFileTypeTS;
    if (this.pathFileTypeTS) {
      this.pathFileTypeTS = path.join(process.cwd(), this.pathFileTypeTS);
    }

    this.pathFileTypePHP = flags?.pathFileTypePHP ?? this.conf.pathFileTypePHP;
    if (this.pathFileTypePHP) {
      this.pathFileTypePHP = path.join(process.cwd(), this.pathFileTypePHP);
    }

    this.pathFileSprite = flags?.pathFileSprite ?? this.conf.pathFileSprite;
    if (this.pathFileSprite) {
      this.pathFileSprite = path.join(process.cwd(), this.pathFileSprite);
    }
  }
}
