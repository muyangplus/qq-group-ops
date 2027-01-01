import { describe, expect, it } from "vitest";

import { recognizeAnswer } from "../src/modules/profile/answerRecognizer.js";
import { MemberRoster } from "../src/modules/profile/memberRoster.js";

const info = (major: string, college: string, year = "2022") => ({
  major,
  college,
  year,
});
const classInfo = {
  材化2211: info("材料化学", "化学与生命科学学院"),
  材化2212: info("材料化学", "化学与生命科学学院"),
  化学2211: info("化学", "化学与生命科学学院"),
  应化2211: info("应用化学", "化学与生命科学学院"),
  环工2211: info("环境工程", "环境科学与工程学院"),
  环境类2214: info("环境工程", "环境科学与工程学院"),
  软件工程2301: info("软件工程", "计算机学院", "2023"),
  计科2301: info("计算机科学与技术", "计算机学院", "2023"),
  工管2301: info("工程管理", "土木学院", "2023"),
  电气2205: info("电气工程及其自动化", "电气学院"),
  电子2205: info("电子信息工程", "电子学院"),
  英语2201A: info("英语", "外语学院"),
};
const roster = MemberRoster.fromIndex({
  classes: Object.keys(classInfo),
  majors: [...new Set(Object.values(classInfo).map(({ major }) => major))],
  classInfo,
});
const of = (answer: string) => recognizeAnswer(roster, answer);

describe("recognizeAnswer", () => {
  it.each([
    ["材化2211 张三"],
    ["张三 材化2211"],
    ["材化 2211，张三"],
    ["张三材化2211"],
    ["张三22级材化11班"],
    ["材化-2211-张三"],
    ["材化2211班张三"],
    ["我是材化2211的张三"],
    ["班级：材化２２１１ 姓名：张三"],
    ["22级材化11班 张三"],
    ["2022级材化11班张三"],
    ["材化22级11班 张三"],
    ["材化22级十一班 张三"],
    ["材化202211 张三"],
    ["材料化学2211 张三"],
    ["22级材料化学专业11班，张三"],
    ["化学与生命科学学院 材料化学 材化2211 张三 22123456789"],
    ["材化221122123456789张三"],
    ["你好，我是22级材化11班的张三，麻烦通过一下，谢谢"],
  ])("认得出标准与非标准写法：%s", (answer) => {
    expect(of(answer)).toMatchObject({
      className: "材化2211",
      certainty: "exact",
      name: "张三",
    });
  });

  it.each([
    ["软工2301 张三", "软件工程2301"],
    ["23级软工1班 张三", "软件工程2301"],
    ["我是软工2301 张三", "软件工程2301"],
    ["计算机2301 张三", "计科2301"],
  ])("唯一对得上的简称按推断处理：%s", (answer, className) => {
    expect(of(answer)).toMatchObject({
      className,
      certainty: "inferred",
      name: "张三",
    });
  });

  it.each([
    "姓名班级：张三 材化2211",
    "姓名：张三班级：材化2211",
    "张三班级材化2211",
    "专业：材料化学 班级：2211 姓名：张三",
    "我叫张三来自材化2211",
    "材化2211 张三 求进群",
  ])("字段名和姓名挨着写也分得开：%s", (answer) => {
    expect(of(answer)).toMatchObject({ className: "材化2211", name: "张三" });
  });

  it.each([
    ["姓名：孙英语 班级：材化2211", "孙英语"],
    ["班级：材化2211 姓名：孙英语", "孙英语"],
    ["姓名：孙英语班级：材化2211", "孙英语"],
    ["姓名：欧阳化学 班级：材化2211", "欧阳化学"],
    ["姓名：张三英语 班级：材化2211", "张三"],
  ])("名字里有专业名也认得出：%s", (answer, name) => {
    expect(of(answer)).toMatchObject({ className: "材化2211", name });
  });

  it("「姓名」后面只写了专业名时不当成姓名", () => {
    expect(of("姓名：英语 班级：材化2211").name).toBeUndefined();
    expect(of("姓名：应用化学 班级：材化2211").name).toBeUndefined();
  });

  it("班号写成「年级-一位数」也认得", () => {
    expect(of("计科 23-1 张三")).toMatchObject({
      className: "计科2301",
      name: "张三",
    });
  });

  it("更长的专业名优先，不会认成名字里包含的另一个班", () => {
    expect(of("应用化学2211 张三").className).toBe("应化2211");
    expect(of("化学2211 张三").className).toBe("化学2211");
  });

  it.each([
    ["环工2214 张三", "数据库中另有环工的班，可能写错班号"],
    ["材化2299 张三", "专业对、班号不存在"],
    ["材花2211 张三", "错一个字"],
    ["张三 材花2211", "错一个字，姓名列前"],
    ["张三材化2299", "班号不存在，姓名连写"],
    ["材化22111 张三", "班号多一位"],
    ["材化2211 计科2301 张三", "写了两个班"],
    ["材化11班 张三", "未填写年级"],
    ["电工2205 张三", "无法识别是哪个专业时不乱猜"],
    ["土木工程2301 张三", "只有结尾两个字像另一个专业"],
    ["英语2201 张三", "同号有 A/B 班"],
  ])("无法确定时不猜：%s（%s）", (answer) => {
    const result = of(answer);
    expect(result.className).toBeUndefined();
    expect(result.name).toBe("张三");
    expect(["uncertain", "none"]).toContain(result.certainty);
  });

  it("像班级但对不上的都明确标成无法确定", () => {
    for (const answer of [
      "环工2214 张三",
      "材化2299 张三",
      "材花2211 张三",
      "材化22111 张三",
      "材化2211 计科2301 张三",
      "材化11班 张三",
      "英语2201 张三",
      "2211材化 张三",
      "某某2211 张三",
    ]) {
      expect(of(answer).certainty, answer).toBe("uncertain");
    }
  });

  it("未填写班级时说明看到了什么", () => {
    expect(of("张三")).toMatchObject({ certainty: "none", name: "张三" });
    expect(of("张三").hint).toBeUndefined();
    expect(of("材料化学 张三").hint).toBe("major_only");
    expect(of("材化0911 张三")).toMatchObject({
      certainty: "none",
      hint: "not_found",
    });
    expect(of("")).toMatchObject({ certainty: "none", nameUncertain: false });
  });

  it("姓名：标注优先，不把简称、客套话和专业当成姓名", () => {
    expect(of("材化2211 姓名：张三").name).toBe("张三");
    expect(of("我叫李四，材化2211").name).toBe("李四");
    expect(of("环工2211 小明").name).toBe("小明");
    expect(of("材化2211 阿依古丽·买买提").name).toBe("阿依古丽·买买提");
    for (const answer of [
      "材化2211",
      "材化2211 申请入群",
      "材化2211 你好 谢谢",
      "软工2301",
      "材料化学 材化2211",
      "",
    ]) {
      expect(of(answer).name, answer).toBeUndefined();
      expect(of(answer).nameUncertain, answer).toBe(false);
    }
  });

  it("外文名或一长串字：标成认不准", () => {
    expect(of("材化2211 John Smith")).toMatchObject({ nameUncertain: true });
    expect(of("John Smith").nameUncertain).toBe(false);
  });

  describe("用真实索引试出来的问题", () => {
    const real = {
      物流2411: info("物流管理[3+4]", "商学院", "2024"),
      机械2211: info("机械设计制造及其自动化[中外合作办学]", "机械学院"),
      电气2211: info("电气工程及其自动化", "电气学院"),
      建电2211: info("建筑电气与智能化", "土木学院"),
      电气2212: info("电气工程及其自动化", "电气学院"),
      英语2211: info("英语", "外语学院"),
      "英语(师范)2211": info("英语(师范)", "外语学院"),
      "数学(师范)2211": info("数学(师范)", "理学院"),
      智能建造2211: info("智能建造", "土木学院"),
      人工智能2211: info("人工智能", "计算机学院"),
      物理2211: info("物理学", "理学院"),
      物理师范2211: info("物理学(师范)", "理学院"),
      学前师范2211: info("学前教育", "教育学院"),
      数学师范2212: info("数学与应用数学(师范)", "理学院"),
      计算机2211: info("计算机科学与技术", "计算机学院"),
      计算机Z2211: info("计算机科学与技术", "计算机学院"),
      环设2211: info("环境设计[4+0]", "艺术学院"),
      电子2211: info("电子信息工程", "电子学院"),
      自动化2211: info("机械电子与信息控制", "机械学院"),
    };
    const realRoster = MemberRoster.fromIndex({
      classes: Object.keys(real),
      majors: [...new Set(Object.values(real).map(({ major }) => major))],
      classInfo: real,
    });
    const at = (answer: string) => recognizeAnswer(realRoster, answer);

    it.each([
      ["物流管理[3+4]2411 张三", "物流2411"],
      ["物流管理（3+4）2411 张三", "物流2411"],
      ["24级物流管理[3+4]11班 张三", "物流2411"],
      ["22级机械设计制造及其自动化[中外合作办学]11班 张三", "机械2211"],
      ["英语（师范）2211 张三", "英语(师范)2211"],
      ["英语师范2211 张三", "英语(师范)2211"],
      ["张三电气2211", "电气2211"],
      ["物理师范2211 张三", "物理师范2211"],
      ["物理2211 张三", "物理2211"],
      ["22级物理师范11班 张三", "物理师范2211"],
      ["物理学（师范）2211 张三", "物理师范2211"],
      ["学前师范2211 张三", "学前师范2211"],
      ["学前教育[师范]2211 张三", "学前师范2211"],
      ["计算机Z2211 张三", "计算机Z2211"],
      ["计算机Z-2211 张三", "计算机Z2211"],
      ["【计算机Z】2211 张三", "计算机Z2211"],
      ["数学师范2212 张三", "数学师范2212"],
      ["数学与应用数学师范2212 张三", "数学师范2212"],
      ["环 境 设 计 [ 4 + 0 ] 2 2 1 1 张 三", "环设2211"],
      ["电 气 2 2 1 1 张 三", "电气2211"],
    ])("标注和很长的专业名：%s", (answer, className) => {
      expect(at(answer)).toMatchObject({
        className,
        certainty: "exact",
        name: "张三",
      });
    });

    it.each([
      ["建筑电气2211 张三", "建电2211"],
      ["英语2211 张三", "英语2211"],
      ["计算机2211 张三", "计算机2211"],
      ["电信2211 张三", "电子2211"],
      ["数学2211 张三", "数学(师范)2211"],
      ["22级机械设计制造及其自动化11班 张三", "机械2211"],
    ])("少写了内容但只有一个合适的：算推断 %s", (answer, className) => {
      expect(at(answer)).toMatchObject({ className, certainty: "inferred" });
    });

    it.each([
      ["建筑电气2212 张三"],
      ["某械电气2211 张三"],
      ["智能2211 张三"],
      ["电气（师范）2211 张三"],
    ])("多出来的字不能忽略，像两个专业的不猜：%s", (answer) => {
      expect(at(answer)).toMatchObject({
        certainty: "uncertain",
        name: "张三",
      });
      expect(at(answer).className).toBeUndefined();
    });
  });
});
