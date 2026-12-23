import chalk from "chalk";
import got, {RequestError} from "got";
import fs from "node:fs";
import path from "node:path";

import {FIGMA_API_BASE} from "./constants.js";
import {clearDesignSystem} from "./document.js";
import {downloadImage} from "./download-image.js";
import {IFigmaDefaultConfProject} from "./entities/conf.js";
import {IFigmaImageFileResponse} from "./entities/figma.js";
import {IFigmaIcon, IFigmaIconType} from "./entities/icons.js";
import {stabilizeIds} from "./svg.js";

const MAX_PARALLEL_DOWNLOADS = 10;

const chunkArray = <T>(array: T[], chunkSize: number):  T[][] => {
  const chunks = [];
  for (let i = 0; i < array.length; i += chunkSize) {
    chunks.push(array.slice(i, i + chunkSize));
  }

  return chunks;
};

// Figma could not finish rendering in time (400 or 5xx) or the request was too long
const TOO_MANY_ICONS_STATUSES = new Set([400, 413, 414, 500, 502, 503, 504]);

type RenderOptions = {fileId: string, icons: IFigmaIcon[], personalToken: string};

// The original error is not used as a cause: its url contains the ids of all icons
function renderError(error: RequestError, icons: IFigmaIcon[]) {
  let reason = error.message;
  if (error.response) {
    const {body, statusCode, statusMessage} = error.response;
    reason = `${statusCode} (${statusMessage})`;
    try {
      const {err, message} = JSON.parse(String(body));
      reason = `${err || message || statusMessage} (${statusCode})`;
    } catch {
      // The response is not a json, the status is enough
    }
  }

  const subject = icons.length === 1 ? `the icon [${icons[0].name}]` : `${icons.length} icons`;

  return new Error(`Figma could not render ${subject}: ${reason}`);
}

// Returns urls of the rendered icons by icon id.
// If Figma cannot render all icons at once, asks for each half separately.
async function getImageUrls({fileId, icons, personalToken}: RenderOptions): Promise<Record<string, string>> {
  try {
    const response = await got.get(`images/${fileId}`, {
      headers: {
        'Content-Type': 'application/json',
        'X-Figma-Token': personalToken
      },
      prefixUrl: FIGMA_API_BASE,
      // Several icons are retried by halves, so the same slow request is not repeated
      retry: icons.length > 1 ? {statusCodes: [408, 429]} : {},
      searchParams: {
        format: 'svg',
        ids: icons.map(icon => icon.id).join(',')
      }
    }).json<IFigmaImageFileResponse>();

    return response.images ?? {};
  } catch (error) {
    if (icons.length === 1 || !TOO_MANY_ICONS_STATUSES.has(error.response?.statusCode)) {
      throw renderError(error, icons);
    }
  }

  // One after another: if an icon is broken, the rest is not requested in vain
  const middle = Math.ceil(icons.length / 2);
  const first = await getImageUrls({fileId, icons: icons.slice(0, middle), personalToken});
  const second = await getImageUrls({fileId, icons: icons.slice(middle), personalToken});

  return {...first, ...second};
}

export async function downloadListIcons({maxIconsPerRequest, ...options}: RenderOptions & {maxIconsPerRequest: number}) {
  const {icons} = options;
  // The same icon may be used in several projects, but it is enough to render it once
  const uniqueIcons = [...new Map(icons.map((icon) => [icon.id, icon])).values()];
  const responses = await Promise.all(chunkArray(uniqueIcons, maxIconsPerRequest)
    .map((chunk) => getImageUrls({...options, icons: chunk})));
  const images: Record<string, string> = Object.assign({}, ...responses);

  return icons.map((icon) => {
    if (!icon.name || !(/^[\d_a-z-]+$/.test(icon.name))) {
      console.log(chalk.bgRed.bold(`Incorrect icon name: [${icon.name}]`));
    }

    icon.src = images[icon.id];

    return icon;
  });
}

// Maps items with at most `limit` promises running at the same time.
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;

  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };

  await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker));

  return results;
}

// Downloads all icons and only then replaces the project directories,
// so a failed download leaves the existing icons untouched.
export async function downloadAllIcons({icons, onProgress, projects}: {icons: IFigmaIcon[], onProgress?: (done: number) => void, projects: IFigmaDefaultConfProject[]}) {
  let done = 0;
  const contents = await mapLimit(icons, MAX_PARALLEL_DOWNLOADS, async (icon) => {
    const svg = await downloadImage(icon);
    onProgress?.(++done);

    return svg;
  });

  await clearDesignSystem(projects.map((project) => path.join(process.cwd(), project.path)));

  const typeIcons = await Promise.all(icons.map((icon, index) => saveIcon(icon, contents[index])));

  return typeIcons.filter(icon => !icon.skipSprite);
}

async function saveIcon({name, project, skipSprite}: IFigmaIcon, svg: string): Promise<IFigmaIconType> {
  const filename = `${name}.svg`;
  const imagePath = path.join(process.cwd(), project.path, filename);
  const typeName = [project.prefix, name].join('.');
  const content = stabilizeIds(svg, typeName);

  await fs.promises.writeFile(imagePath, content, 'utf8');

  return {
    filename,
    name,
    path: imagePath,
    projectPrefix: project.prefix,
    size: (Buffer.byteLength(content) / 1024).toFixed(2) + ' KiB',
    skipSprite,
    typeName,
  };
}
