/** 从去掉班级之后的回答里找姓名。 */

export interface RecognizedName {
  name?: string | undefined;
  /** 剩下的内容像姓名但认不准（外文名、很长的一段字）。 */
  uncertain: boolean;
}

const HAN = "\\u4e00-\\u9fa5";

/** 「姓名：张三」「我叫张三」：写明了就以它为准。少数民族姓名允许带间隔号。 */
const LABELED = new RegExp(
  `(?:姓名|名字|我叫|名叫)\\s*(?:是|为)?\\s*[:：]?\\s*([${HAN}]{2,10}(?:[·•・][${HAN}]{1,10})+|[${HAN}]{2,4})`,
  "u",
);
/** 写明的姓名自成一段：两到四个汉字，后面没有连着别的汉字。 */
const LABELED_WHOLE = new RegExp(
  `(?:姓名|名字|我叫|名叫)\\s*(?:是|为)?\\s*[:：]?\\s*([${HAN}]{2,4})(?![${HAN}])`,
  "u",
);
const DOTTED = new RegExp(`[${HAN}]{2,10}(?:[·•・][${HAN}]{1,10})+`, "u");

/** 姓名之外的字段名，可能带着「和」「+」与姓名写在一起；不分开会被当成姓名的一部分。 */
const OTHER_FIELDS =
  /(?:[和与及、+/&]\s*)?(?:班级|学号|专业|年级|学院|性别|手机号?|电话|来自|就读于)/gu;

/** 字段名、客套话与入群用语：不会是姓名。长的在前。 */
const FILLERS =
  /请管理员通过|求进群|求入群|求加群|麻烦通过一下|求通过|请通过|通过一下|申请入群|申请加入|申请加群|想加入|想进群|想入群|管理员|群主|姓名|名字|我叫|我是|学号|班级|专业|年级|学院|大学|学生|同学|老师|学长|学姐|新生|本人|班长|来自|就读于|申请|入群|加群|进群|加入|通过|麻烦|谢谢|感谢|你好|您好|大[一二三四]|研[一二三]/gu;

/** 段首的虚字；去掉后至少还剩两个字才去。 */
const LEADING = new RegExp(`^[的是叫我班级系]+(?=[${HAN}]{2})`, "u");

const SURNAMES = new Set(
  "王李张刘陈杨黄赵周吴徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤温康施文牛樊葛邢安齐易乔伍庞颜倪庄聂章鲁岳翟殷詹申欧耿关兰焦俞左柳甘祝包宁尚符舒阮柯纪梅童凌毕单季裴霍涂成苗谷盛曲翁冉骆蓝路游辛靳欧管柴蒙鲍华喻祁蒲房滕屈饶解牟艾尤阳时穆农司卓古吉缪简车项连芦麦褚娄窦戚岑景党宫费卜冷晏席卫米柏宗瞿桂全佟应臧闵苟邬边卞姬师和仇栾隋商刁沙荣巫寇桑郎甄丛仲虞敖巩明佘池查麻苑迟邝封官谈匡鞠惠荆乐冀郁胥南班储原栗燕楚鄢劳谌奚皮粟冼蔺楼盘满闻位厉伊仝区郜海阚花权强帅屠豆朴盖练廉禹井祖漆巴丰支卿国狄平计索宣晋相初门云容敬来扈晁芮都普阙浦戈伏鹿薄邸雍辜羊阿乌母裘亓修邰赫杭况那宿鲜印逯隆茹诺战慕危玉银亢嵇公哈湛宾戎勾茅利於呼居揭干但尉冶斯元束檀衣信展阴昝智幸奉植衡富尧闭由".split(
    "",
  ),
);
const COMPOUND_SURNAMES =
  /^(?:欧阳|上官|司马|诸葛|东方|皇甫|尉迟|公孙|慕容|令狐|司徒|夏侯|端木|南宫|长孙|宇文)/u;

/** 两到四个汉字，且以常见姓氏开头。 */
export function looksLikeName(text: string): boolean {
  return (
    new RegExp(`^[${HAN}]{2,4}$`, "u").test(text) &&
    (SURNAMES.has(text[0]!) || COMPOUND_SURNAMES.test(text))
  );
}

/**
 * 「姓名：孙英语」：名字正好是专业名。去掉专业名后只剩姓，所以要先认出来。
 *
 * 「姓名：张三英语」去掉专业名后还剩完整姓名，不归这里管。
 */
function nameWithMajor(
  text: string,
  blocked: readonly string[],
): string | undefined {
  const written = LABELED_WHOLE.exec(text.replace(OTHER_FIELDS, " "))?.[1];
  if (written === undefined || !looksLikeName(written)) {
    return undefined;
  }
  const surname = blocked
    .filter((word) => word.length > 0 && written.endsWith(word))
    .map((word) => written.slice(0, -word.length))
    .find(
      (left) =>
        left.length === 1 || (left.length === 2 && COMPOUND_SURNAMES.test(left)),
    );
  return surname !== undefined && !blocked.includes(written)
    ? written
    : undefined;
}

/**
 * @param text 已经去掉班级写法的回答
 * @param blocked 专业与学院名：不会是姓名
 */
export function recognizeName(
  text: string,
  blocked: readonly string[],
): RecognizedName {
  const withMajor = nameWithMajor(text, blocked);
  if (withMajor !== undefined) {
    return { name: withMajor, uncertain: false };
  }
  let rest = text;
  for (const word of blocked) {
    if (word.length > 0) {
      rest = rest.replaceAll(word, " ");
    }
  }
  const labeled = LABELED.exec(rest.replace(OTHER_FIELDS, " "))?.[1];
  if (labeled !== undefined) {
    // 「我叫张三，是材化2211的」：班级去掉后，「是」会留在姓名后面
    return { name: labeled.replace(/(?<=..)是$/u, ""), uncertain: false };
  }
  const dotted = DOTTED.exec(text)?.[0].replace(LEADING, "");
  if (dotted !== undefined) {
    return { name: dotted, uncertain: false };
  }

  rest = rest.replace(FILLERS, " ");

  // 按「最大连续汉字段」切分，避免把一长串字切成片段误判为姓名
  const runs = (rest.match(new RegExp(`[${HAN}]+`, "gu")) ?? []).map((run) =>
    run.replace(LEADING, ""),
  );
  const candidates = runs.filter(
    (run) =>
      run.length >= 2 &&
      run.length <= 4 &&
      !blocked.some((word) => word.startsWith(run)),
  );
  const name =
    candidates.find(looksLikeName) ?? candidates[0];
  if (name !== undefined) {
    return { name, uncertain: false };
  }
  return {
    uncertain:
      runs.some((run) => run.length > 4) || /[a-z]{2,}/iu.test(rest),
  };
}
