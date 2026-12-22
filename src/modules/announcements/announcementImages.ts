/** 定时发言的图片：格式校验与本地存取。库里只存文件名，原图放在 `data/` 下。 */

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { getLogger } from "../../kernel/logger.js";
import type { AnnouncementImage } from "./announcementModel.js";

const log = getLogger("scheduled-announcements");

/** 图片目录（相对启动目录，与数据库同在 `data/` 下，更新程序时不会动它）。 */
export const ANNOUNCEMENT_IMAGE_DIR = "data/announcement-images";
export const ANNOUNCEMENT_IMAGE_MAX_BYTES = 5 * 1_024 * 1_024;

type ImageType = "png" | "jpg";

/** 文件名由我们生成；读库时按这个形状校验，路径不会跑出图片目录。 */
const IMAGE_FILE = /^[0-9a-f-]{36}\.(?:png|jpg)$/u;

const SIGNATURES: ReadonlyArray<readonly [ImageType, readonly number[]]> = [
  ["png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ["jpg", [0xff, 0xd8, 0xff]],
];

export function isAnnouncementImageFile(value: unknown): value is string {
  return typeof value === "string" && IMAGE_FILE.test(value);
}

export function imageMimeOf(file: string): "image/png" | "image/jpeg" {
  return file.endsWith(".png") ? "image/png" : "image/jpeg";
}

/** 看文件头认格式，不信扩展名；不能发的返回原因。 */
export function checkAnnouncementImage(
  data: Uint8Array,
): { ok: true; type: ImageType } | { ok: false; error: string } {
  if (data.byteLength === 0) {
    return { ok: false, error: "图片是空的" };
  }
  if (data.byteLength > ANNOUNCEMENT_IMAGE_MAX_BYTES) {
    return { ok: false, error: "图片不能超过 5 MB" };
  }
  const type = SIGNATURES.find(([, bytes]) =>
    bytes.every((byte, index) => data[index] === byte),
  )?.[0];
  return type
    ? { ok: true, type }
    : { ok: false, error: "只支持 png 和 jpg 图片" };
}

export class AnnouncementImageStore {
  public constructor(private readonly dir = ANNOUNCEMENT_IMAGE_DIR) {}

  public async save(
    data: Uint8Array,
    type: ImageType,
  ): Promise<AnnouncementImage> {
    const file = `${randomUUID()}.${type}`;
    await mkdir(this.dir, { recursive: true });
    await writeFile(path.join(this.dir, file), data, { mode: 0o600 });
    return { file, bytes: data.byteLength };
  }

  /** 读原图；文件不在（例如换了机器只搬了数据库）返回 undefined。 */
  public async read(image: AnnouncementImage): Promise<Uint8Array | undefined> {
    try {
      return await readFile(path.join(this.dir, image.file));
    } catch (error) {
      log.warn("announcement image unreadable", {
        file: image.file,
        error: messageOf(error),
      });
      return undefined;
    }
  }

  /** 删不掉只记日志：多留一个文件不影响使用。 */
  public async remove(image: AnnouncementImage): Promise<void> {
    try {
      await rm(path.join(this.dir, image.file), { force: true });
    } catch (error) {
      log.warn("announcement image not removed", {
        file: image.file,
        error: messageOf(error),
      });
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
