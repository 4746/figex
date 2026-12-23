// eslint-disable-next-line import/no-named-as-default
import got from "got";

import {IFigmaIcon} from "./entities/icons.js";

// Downloads the svg of an icon. The url points to a file storage, not to the Figma API,
// so the personal token must not be sent there.
export async function downloadImage({name, src}: IFigmaIcon): Promise<string> {
  if (!src) {
    throw new Error(`Figma could not render the icon [${name}]`);
  }

  let content: string;
  try {
    content = await got.get(src).text();
  } catch (error) {
    throw new Error(`Failed to download the icon [${name}]: ${error.message}`, {cause: error});
  }

  if (!/<svg\b/.test(content)) {
    throw new Error(`Failed to download the icon [${name}]: the response is not an svg`);
  }

  return content;
}
