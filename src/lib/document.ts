import chalk from "chalk";
// eslint-disable-next-line import/no-named-as-default
import got from "got";
import fs from "node:fs";

import {FIGMA_API_BASE} from "./constants.js";
import {IFigmaDefaultConfDesignSystem, IFigmaDefaultConfProject, TFigmaFrameName} from "./entities/conf.js";
import {IFigmaDocumentChildren} from "./entities/document.js";
import {IFigmaFileResponse} from "./entities/figma.js";
import {IFigmaIcon} from "./entities/icons.js";

/**
 * Removes all project directories and creates them again, empty.
 * Everything is removed before anything is created, because project directories may be nested.
 *
 * @param {string[]} projectPaths - Absolute paths to the project directories.
 * @return {Promise<void>} A promise that resolves when all directories are ready for writing.
 */
export async function clearDesignSystem(projectPaths: string[]) {
  await Promise.all(projectPaths.map((dir) => fs.promises.rm(dir, {force: true, maxRetries: 10, recursive: true})));
  await Promise.all(projectPaths.map((dir) => fs.promises.mkdir(dir, {recursive: true})));
}

// "logo/raw" in Figma: save the icon to the project folder, but do not add it to the sprite.
const RAW_SUFFIX = /\s*\/\s*raw\s*$/i;

// Icon names become file names, so slashes from Figma ("arrow/left") are replaced with dashes.
function normalizeName(name: string, removeFromName: string) {
  return name.replace(removeFromName ?? '', '').replace(RAW_SUFFIX, '').replaceAll(/\s*[/\\]+\s*/g, '-');
}

function getDocumentProject({frame, node, project, removeFromName}: {frame: TFigmaFrameName, node: IFigmaDocumentChildren, project: IFigmaDefaultConfProject, removeFromName: string}) {
  const frameNameArr = frame.split('/').filter(Boolean);
  const frameName = frameNameArr.pop();
  const frameRoot = getPathToFrame(node, frameNameArr);

  if (!frameRoot.children.some((c) => c.name === frameName)) {
    throw new Error(chalk.red(`Can't find (${frameName}) Frame on this page, check your settings`));
  }

  // Figma omits `visible` for visible nodes and cannot render hidden ones
  const iconsArray = frameRoot.children.find(c => c.name === frameName).children.filter((icon) => icon.visible !== false);

  const icons = iconsArray.map<IFigmaIcon>((icon) => ({
    frameName,
    id: icon.id,
    name: normalizeName(icon.name, removeFromName),
    project,
    skipSprite: project.skipSprite === true || RAW_SUFFIX.test(icon.name),
    src: null
  }));

  return findDuplicates('name', icons);
}

/**
 * @inheritDoc https://www.figma.com/developers/api#get-files-endpoint
 */
export async function getDocument({designSystem, fileId, page, personalToken, removeFromName}: {designSystem: IFigmaDefaultConfDesignSystem, fileId: string, page: string, personalToken: string, removeFromName: string}) {
  const response = await got.get(`files/${fileId}`, {
    headers: {
      'Content-Type': 'application/json',
      'X-Figma-Token': personalToken
    },
    prefixUrl: FIGMA_API_BASE,
  }).json<IFigmaFileResponse>();

  if (!response) {
    throw new Error(chalk.red(`Download file: ${fileId}`));
  }

  const pageDocument = response.document.children.find((c) => c.name === page);

  if (!pageDocument) {
    throw new Error(chalk.red(`Page cannot be found '${page}', check the settings`));
  }

  let icons = [];
  return Object.keys(designSystem.projects).reduce((acc:  IFigmaIcon[], franeName: TFigmaFrameName) => {
    icons = getDocumentProject({
      frame: franeName,
      node: pageDocument,
      project: designSystem.projects[franeName],
      removeFromName,
    })
    return [...acc, ...icons];
  }, []);
}

function getPathToFrame(root: IFigmaDocumentChildren, current: string[]): IFigmaDocumentChildren {
  if (current.length === 0) {
    return root;
  }

  const pathFrame = [...current];
  const name = pathFrame.shift();
  const foundChild = root.children.find((c) => c.name === name);

  if (!foundChild) {
    return root;
  }

  return getPathToFrame(foundChild, pathFrame);
}

/**
 * Identifies duplicate objects within an array based on the specified property name and renames the duplicates to make them unique.
 *
 * @param {string} propertyName - The name of the property to check for duplicates.
 * @param {IFigmaIcon[]} arr - The array of objects to be evaluated for duplicates.
 * @return {IFigmaIcon[]} - Returns a new array with updated objects, ensuring no duplicate values exist for the given property name.
 */
function findDuplicates(propertyName: string, arr: IFigmaIcon[]): IFigmaIcon[] {
  let IDX = 1;
  return arr.reduce((acc, current) => {
    const x = acc.find(item => item[propertyName] === current[propertyName]);
    if (x) {
      console.log(chalk.bgRed.bold(`Duplicate icon name: ${x[propertyName]}. Fix the figma file`));

      current[propertyName] = `${current[propertyName]}-duplicate-name${IDX}`;
      IDX++
    }

    return [...acc, current];
  }, []);
}
