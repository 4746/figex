import chalk from "chalk";
// eslint-disable-next-line import/no-named-as-default
import got from "got";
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

export async function downloadListIcons({fileId, icons, personalToken}: {fileId: string, icons: IFigmaIcon[], personalToken: string}) {
  const chunks = chunkArray(icons, 300);

  const allResponses = await Promise.all(chunks.map(async (chunk) => got.get(`images/${fileId}`, {
      headers: {
        'Content-Type': 'application/json',
        'X-Figma-Token': personalToken
      },
      prefixUrl: FIGMA_API_BASE,
      searchParams: {
        format: 'svg',
        ids: chunk.map(icon => icon.id).join(',')
      }
    }).json<IFigmaImageFileResponse>()));

  // Combination of results
  const images = allResponses.flatMap<Record<string, string>>(response => response?.images)
    .reduce((acc, record) => {
      // eslint-disable-next-line unicorn/no-array-for-each
      Object.entries(record).forEach(([key, value]) => {
        // Add a value to an existing key or create a new one
        acc[key] = acc[key] ? `${acc[key]},${value}` : value;
      });

      return acc;
    }, {} as Record<string, string>)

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
      // eslint-disable-next-line no-await-in-loop
      results[index] = await fn(items[index]);
    }
  };

  await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker));

  return results;
}

// Downloads all icons and only then replaces the project directories,
// so a failed download leaves the existing icons untouched.
export async function downloadAllIcons({icons, projects}: {icons: IFigmaIcon[], projects: IFigmaDefaultConfProject[]}) {
  const contents = await mapLimit(icons, MAX_PARALLEL_DOWNLOADS, downloadImage);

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
