import { beforeEach, describe, expect, it } from "vitest";

import { ActivityService } from "../src/modules/activity/activity.js";

/** 报名状态机：未报名 / 已报名 / 候补 之间的流转，以及空位的去向。 */
describe("activity registration state machine", () => {
  let service: ActivityService;

  beforeEach(() => {
    service = new ActivityService(undefined, undefined, undefined, {
      generateCode: () => "ACT001",
    });
    service.createActivity({
      activityId: "a1",
      groupId: "g1",
      title: "迎新晚会",
      createdBy: "admin",
      capacity: 1,
    });
    service.openActivity("a1");
  });

  const join = (userId: string) => service.joinActivity({ activityId: "a1", userId });
  const quit = (userId: string) =>
    service.cancelRegistrationWithPromotion(
      service.findRegistration("a1", userId)!.registrationId,
      userId,
    );
  const registered = () => service.listRegistrations("a1").map((item) => item.userId);
  const waiting = () => service.listWaitlist("a1").map((item) => item.userId);

  it("fills the last seat, then queues later applicants in order", () => {
    expect(join("u1")).toMatchObject({ status: "registered", becameFull: true });
    expect(join("u2")).toMatchObject({ status: "waitlisted", position: 1 });
    expect(join("u3")).toMatchObject({ status: "waitlisted", position: 2 });
    expect(() => join("u1")).toThrow("你已经报名过该活动了");
    expect(() => join("u3")).toThrow("你已经在候补名单里（第 2 位）");
  });

  it("releases every frozen seat at once, without exceeding a lowered capacity", () => {
    service.updateActivity("a1", { capacity: 3 });
    for (const userId of ["u1", "u2", "u3", "u4", "u5", "u6"]) {
      join(userId);
    }
    for (const userId of ["u1", "u2", "u3"]) {
      quit(userId);
    }
    service.updateActivity("a1", { capacity: 2 });

    expect(service.releaseAllHeldSlots("a1").map((item) => item.userId)).toEqual([
      "u4",
      "u5",
    ]);
    expect(service.heldSlots("a1")).toBe(0);
    expect(registered()).toEqual(["u4", "u5"]);
    expect(waiting()).toEqual(["u6"]);
  });

  it("manual mode freezes the freed seat until it is released", () => {
    join("u1");
    join("u2");
    expect(quit("u1").heldSlots).toBe(1);
    expect(registered()).toEqual([]);
    // 冻结名额仍算占用：新人只能排队，不能插到候补前面
    expect(join("u3")).toMatchObject({ status: "waitlisted", position: 2 });

    expect(service.releaseHeldSlot("a1")).toMatchObject({
      released: "promoted",
      promoted: { userId: "u2" },
      heldSlots: 0,
    });
    expect(registered()).toEqual(["u2"]);
    expect(waiting()).toEqual(["u3"]);
    expect(service.releaseHeldSlot("a1")).toBeUndefined();
  });

  it("releasing with an empty waitlist reopens the seat", () => {
    join("u1");
    quit("u1");
    expect(service.releaseHeldSlot("a1")).toEqual({ released: "opened", heldSlots: 0 });
    expect(join("u2")).toMatchObject({ status: "registered" });
  });

  it("auto mode promotes the first in line immediately", () => {
    service.updateActivity("a1", { waitlistPromotion: "auto" });
    join("u1");
    join("u2");
    expect(quit("u1")).toMatchObject({ promoted: { userId: "u2" }, heldSlots: 0 });
    expect(registered()).toEqual(["u2"]);
    expect(waiting()).toEqual([]);
  });

  it("does not freeze a seat when there is no limit", () => {
    service.updateActivity("a1", { capacity: undefined });
    join("u1");
    expect(quit("u1").heldSlots).toBe(0);

    service.updateActivity("a1", { capacity: 1 });
    expect(join("u2")).toMatchObject({ status: "registered" });
  });
});
