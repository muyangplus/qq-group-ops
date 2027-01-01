import { encode, renderSVG } from "uqr";

/** 活动二维码：在网页里画，链接不发给别的网站。 */

const QUIET_ZONE = 4;
const WIDTH = 720;
const QR_SIZE = 600;
const PADDING = (WIDTH - QR_SIZE) / 2;
const FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

/** 页面上显示的二维码，`<img>` 直接能用。 */
export function qrDataUrl(url: string): string {
  return `data:image/svg+xml,${encodeURIComponent(renderSVG(url, { ecc: "M", border: QUIET_ZONE }))}`;
}

/** 可以发到群里或打印的图片：二维码，下面写活动名和短码。 */
export function qrPoster(url: string, title: string, code: string): Promise<Blob> {
  const { data, size } = encode(url, { ecc: "M", border: QUIET_ZONE });
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = QR_SIZE + PADDING + 170;
  const context = canvas.getContext("2d");
  if (!context) {
    return Promise.reject(new Error("浏览器无法生成图片，请直接截图。"));
  }
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000";
  // 每格取整数像素，否则格子之间会有细缝，影响识别
  const cell = Math.floor(QR_SIZE / size);
  const offset = Math.round((WIDTH - cell * size) / 2);
  data.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) {
        context.fillRect(offset + x * cell, offset + y * cell, cell, cell);
      }
    });
  });
  context.textAlign = "center";
  const textTop = offset + cell * size + 40;
  context.font = `600 36px ${FONT}`;
  context.fillText(fitText(context, title, WIDTH - 2 * PADDING), WIDTH / 2, textTop);
  context.fillStyle = "#555";
  context.font = `26px ${FONT}`;
  context.fillText("使用 QQ 扫码添加机器人，接收活动卡片并报名", WIDTH / 2, textTop + 48);
  context.fillText(`已添加机器人的用户，请私信发送 /activity #${code}`, WIDTH / 2, textTop + 88);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("图片生成失败，请直接截图。"))),
      "image/png",
    );
  });
}

function fitText(context: CanvasRenderingContext2D, text: string, width: number): string {
  if (context.measureText(text).width <= width) {
    return text;
  }
  const chars = [...text];
  while (chars.length > 0 && context.measureText(`${chars.join("")}…`).width > width) {
    chars.pop();
  }
  return `${chars.join("")}…`;
}
