import {Command, Flags, Interfaces} from '@oclif/core'
import chalk from "chalk";
import {readJson} from "fs-extra/esm";
import {Listr, ListrTask, PRESET_TIMER} from "listr2";
import fs from "node:fs";
import path from "node:path";

import {getBuildVersion} from "../lib/build-version.js";
import {CONFIG_FILE_NAME} from "../lib/constants.js";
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
  static description = 'Sync svg icons'

  static examples = [
    '<%= config.bin %> <%= command.id %> --help',
  ]

  static flags = {
    fileId: Flags.string({description: 'Figma fileId or create env.FIGMA_FILE_ID',  env: 'FIGMA_FILE_ID', requiredOrDefaulted: false}),
    nameExportType: Flags.string({description: 'Name enum .ts or .php', requiredOrDefaulted: false}),
    page: Flags.string({description: '...', env: 'FIGMA_PAGE', requiredOrDefaulted: false}),
    pathFileSprite: Flags.string({description: 'Represents the path to a sprite svg file.', requiredOrDefaulted: false}),
    pathFileType: Flags.string({description: 'Represents the file type of a given path.', requiredOrDefaulted: false}),
    pathFileTypePHP: Flags.string({description: 'Name enum .php', requiredOrDefaulted: false}),
    pathFileTypeTS: Flags.string({description: 'Name enum .ts', requiredOrDefaulted: false}),
    phpNamespace: Flags.string({description: 'The PHP namespace represents the namespace of a PHP enum file.', requiredOrDefaulted: false}),
    phpUse: Flags.string({description: 'Extend enum via use OtherEnums', requiredOrDefaulted: false}),
    prefixExportType: Flags.string({description: 'Prefix enum', requiredOrDefaulted: false}),
    showResultTable: Flags.boolean({default: false, required: false}),
    silent: Flags.boolean({default: false, required: false}),
    token: Flags.string({env: 'FIGMA_PERSONAL_TOKEN', requiredOrDefaulted: false})
  }

  private conf: IFigmaDefaultConf;
  private fileId: string;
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
