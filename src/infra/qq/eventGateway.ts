import type { QQEvent } from "../../kernel/events.js";

export type EventHandler = (event: QQEvent) => void | Promise<void>;

export interface EventGateway {
  start(handler: EventHandler): Promise<void>;
  stop(): Promise<void>;
}
