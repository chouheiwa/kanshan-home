// 水路设计的四语文案：系统、设备类型与配色。
import type { I18n } from "../types";
import { tr } from "../electric/labels";

export const PLUMB_SYSTEMS = ["cold", "hot", "drain", "recirc", "gas"] as const;
export type PlumbSystem = (typeof PLUMB_SYSTEMS)[number];

export const PLUMB_KINDS = [
  "supply", "stack", "water_heater", "sink", "basin", "shower", "toilet",
  "washer", "dishwasher", "purifier", "disposer", "floor_drain",
  "gas_heater", "gas_valve", "robot_dock", "water_manual",
] as const;
export type PlumbKind = (typeof PLUMB_KINDS)[number];

export const PLUMB_SYSTEM_LABEL: Record<PlumbSystem, I18n> = {
  cold: tr("Cold water", "冷水", "冷水", "給水（冷水）"),
  hot: tr("Hot water", "热水", "熱水", "給湯（温水）"),
  drain: tr("Drainage", "排水", "排水", "排水"),
  recirc: tr("Zero-cold-water loop", "零冷水回水", "零冷水回水", "即湯循環配管"),
  gas: tr("Gas supply", "燃气管道", "燃氣管道", "ガス配管"),
};

export const PLUMB_COLOUR: Record<PlumbSystem, string> = {
  cold: "#2563eb",
  hot: "#dc2626",
  drain: "#475569",
  recirc: "#f97316",
  gas: "#16a34a",
};

export const PLUMB_KIND_LABEL: Record<PlumbKind, I18n> = {
  supply: tr("Water inlet", "主进水口", "主入水口", "給水元栓"),
  stack: tr("Drain stack", "排水立管", "排水立管", "排水立管"),
  water_heater: tr("Water heater", "热水器", "熱水爐", "給湯器"),
  sink: tr("Kitchen sink", "厨房水槽", "廚房星盆", "キッチンシンク"),
  basin: tr("Wash basin", "洗手盆", "洗手盆", "洗面台"),
  shower: tr("Shower mixer", "淋浴花洒", "淋浴花灑", "シャワー水栓"),
  toilet: tr("Toilet", "马桶", "坐廁", "トイレ"),
  washer: tr("Washing machine", "洗衣机", "洗衣機", "洗濯機"),
  dishwasher: tr("Dishwasher", "洗碗机", "洗碗碟機", "食洗機"),
  purifier: tr("Water purifier", "净水器", "濾水器", "浄水器"),
  disposer: tr("Food waste disposer", "垃圾处理器", "廚餘機", "ディスポーザー"),
  floor_drain: tr("Floor drain", "地漏", "地漏", "床排水口"),
  gas_heater: tr("Gas water heater", "燃气热水器", "燃氣熱水爐", "ガス給湯器"),
  gas_valve: tr("Gas valve", "燃气接口", "燃氣接口", "ガス栓"),
  robot_dock: tr("Robot vacuum dock", "扫地机上下水基站", "掃地機上下水基站", "ロボット掃除機給排水基地"),
  water_manual: tr("Manual cold/hot valves", "自定义冷热水口", "自訂冷熱水口", "カスタム給水給湯口"),
};
