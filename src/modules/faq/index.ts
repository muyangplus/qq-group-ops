import type { BotModule } from "../../bot/botModule.js";
import { pageArg } from "../../bot/callbackData.js";
import type { FaqContext } from "./context.js";
import { faqAnswerCard, faqListCard } from "./faqCards.js";

/** 私信常见问答。 */
export function createFaqModule(ctx: FaqContext): BotModule {
  return {
    name: "faq",
    commands: [
      {
        names: ["faq", "问答", "常见问答"],
        title: "常见问答",
        health: "faq",
        binding: "none",
        handle: ({ groupId, userId }) =>
          ctx.helpers.privateOnly(groupId, userId, faqListCard(ctx)),
      },
    ],
    callbacks: [
      {
        namespace: "faq",
        health: "faq",
        render: async ({ action, args }) => {
          const faq =
            action === "show" ? ctx.privateFaq?.find(args[0] ?? "") : undefined;
          // 旧卡片上的问答可能已经停用或删掉：回最新列表
          return faq?.enabled
            ? faqAnswerCard(faq)
            : faqListCard(ctx, action === "page" ? pageArg(args) : 1).rich;
        },
      },
    ],
  };
}
