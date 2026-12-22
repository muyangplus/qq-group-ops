/** 活动行里还没提交的输入（按活动短码存）。 */
export interface ActivityRowDraft {
  /** 「绑定到…」下拉当前选的群。 */
  bindTarget: string;
  /** 「改字段…」选中的字段名。 */
  field: string;
  /** 新值；写法与 `/activity set` 一致（清空写 `clear`）。 */
  value: string;
}

/** 空串对应下拉的提示项（「绑定到…」「改字段…」）；缺省成 `undefined` 时下拉会显示空白。 */
export function emptyRowDraft(): ActivityRowDraft {
  return { bindTarget: "", field: "", value: "" };
}
