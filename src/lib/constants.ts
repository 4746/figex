import {IFigmaDefaultConf} from "./entities/conf.js";

export const CONFIG_FILE_NAME = '.figex.config.json';

export const FIGMA_API_BASE = 'https://api.figma.com/v1'

// Figma has no documented limit, but may not render too many icons in time
export const DEFAULT_MAX_ICONS_PER_REQUEST = 300;

export const DEFAULT_CONF: IFigmaDefaultConf = {
  $schema: './node_modules/@cli107/figex/figex.schema.json',
  designSystem: {
    projects: {
      SetYourFrameName: {
        path: 'src/assets/svg/{setYourFrameName}',
        prefix: 'YourPrefix',
        skipSprite: false,
      }
    }
  },
  fileId: null,
  nameExportType: null,
  page: 'icons',
  pathFileSprite: null,
  pathFileType: null,
  personalToken: null,
  phpNamespace: null,
  phpUse: null,
  removeFromName: 'Icon='
}
