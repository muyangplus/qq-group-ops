import { FileBotCacheStore, type BotCacheStore } from "../infra/qq/botCache.js";
import { FakeQQOfficialAPI } from "../infra/qq/fakeQqOfficial.js";
import { FetchTransport } from "../infra/qq/fetchTransport.js";
import { instrumentTransport } from "../infra/qq/instrumentation.js";
import {
  QQOfficialClient,
  type QQOfficialAPI,
} from "../infra/qq/qqOfficial.js";
import type { Settings } from "../kernel/config.js";
import { getLogger } from "../kernel/logger.js";

/** 有机器人凭据就接官方开放平台，否则用内存假实现（本地开发 / 测试）。 */
export function createOfficialApi(settings: Settings): QQOfficialAPI {
  if (settings.qqBotAppId && settings.qqBotClientSecret) {
    const cacheStore = createBotCacheStore(settings);
    return new QQOfficialClient(
      settings.qqBotAppId,
      settings.qqBotClientSecret,
      {
        token: settings.qqBotToken,
        transport: instrumentTransport(
          new FetchTransport(),
          getLogger("runtime"),
        ),
        ...(cacheStore ? { cacheStore } : {}),
      },
    );
  }
  return new FakeQQOfficialAPI();
}

function createBotCacheStore(settings: Settings): BotCacheStore | undefined {
  const file = settings.qqBotCacheFile.trim();
  return file.length > 0 ? new FileBotCacheStore(file) : undefined;
}
