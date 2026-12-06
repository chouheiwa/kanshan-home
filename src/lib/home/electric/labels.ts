// 电路设计的四语文案：设备、回路类别。
import type { I18n } from "../types";

export const tr = (en: string, hans: string, hant: string, ja: string): I18n => ({ en, "zh-Hans": hans, "zh-Hant": hant, ja });

export const DEVICE_KINDS = [
  "panel", "light", "fan", "switch", "socket", "tv", "desk", "ac", "ac_outdoor", "thermostat", "water_heater", "hob", "oven", "hood", "fridge", "counter",
  "dishwasher", "purifier", "disposer", "washer", "dryer", "rack", "mirror", "curtain", "doorbell", "data", "network_box", "ap",
  "gas_valve", "flue_valve", "robot_dock", "smart_toilet", "erv_unit",
  "pet_litter_socket", "pet_feed_socket", "pet_dryer_socket",
] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export const CIRCUIT_CLASSES = ["lighting", "general", "kitchen", "bathroom", "laundry", "ac", "water_heater", "hob", "oven", "data"] as const;
export type CircuitClass = (typeof CIRCUIT_CLASSES)[number];
/** 一台设备一路的专线类 */
export const DEDICATED: CircuitClass[] = ["ac", "water_heater", "hob", "oven"];

export const DEVICE_LABEL: Record<DeviceKind, I18n> = {
  panel: tr("Electrical panel", "配电箱", "配電箱", "分電盤"),
  light: tr("Ceiling light", "顶灯", "天花燈", "シーリングライト"),
  fan: tr("Exhaust fan", "排气扇", "抽氣扇", "換気扇"),
  switch: tr("Light switch", "灯开关", "燈掣", "照明スイッチ"),
  socket: tr("Socket", "插座", "插座", "コンセント"),
  tv: tr("TV socket group", "电视插座组", "電視插座組", "テレビ用コンセント"),
  desk: tr("Desk sockets", "书桌插座", "書枱插座", "デスク用コンセント"),
  ac: tr("Air-con socket", "空调插座", "冷氣插座", "エアコン用コンセント"),
  ac_outdoor: tr("Outdoor AC unit", "空调外机", "冷氣室外機", "エアコン室外機"),
  thermostat: tr("AC wall thermostat", "空调温控面板", "冷氣溫控面板", "エアコンリモコン"),
  water_heater: tr("Water heater", "热水器", "熱水爐", "給湯器"),
  hob: tr("Induction hob", "电磁炉", "電磁爐", "IHコンロ"),
  oven: tr("Oven", "烤箱", "焗爐", "オーブン"),
  hood: tr("Cooker hood", "油烟机", "抽油煙機", "レンジフード"),
  fridge: tr("Fridge", "冰箱", "雪櫃", "冷蔵庫"),
  counter: tr("Counter socket", "台面插座", "枱面插座", "カウンター用コンセント"),
  dishwasher: tr("Dishwasher", "洗碗机", "洗碗碟機", "食洗機"),
  purifier: tr("Water purifier", "净水器", "濾水器", "浄水器"),
  disposer: tr("Food waste disposer", "垃圾处理器", "廚餘機", "ディスポーザー"),
  washer: tr("Washing machine", "洗衣机", "洗衣機", "洗濯機"),
  dryer: tr("Dryer", "烘干机", "乾衣機", "乾燥機"),
  rack: tr("Electric drying rack", "电动晾衣架", "電動晾衫架", "電動物干し"),
  mirror: tr("Mirror light / cabinet", "镜前灯 / 镜柜", "鏡前燈 / 鏡櫃", "ミラーライト・ミラーキャビネット"),
  curtain: tr("Curtain motor power", "电动窗帘电源", "電動窗簾電源", "電動カーテン電源"),
  doorbell: tr("Doorbell / smart lock power", "门铃 / 智能门锁电源", "門鐘 / 智能門鎖電源", "ドアホン・スマートロック電源"),
  data: tr("Network point", "网口", "網絡插座", "LANコンセント"),
  network_box: tr("Fibre / weak-current box", "光纤 / 弱电箱", "光纖 / 弱電箱", "光回線・弱電ボックス"),
  ap: tr("Ceiling Wi-Fi AP", "吸顶无线 AP", "吸頂無線 AP", "天井Wi-Fiアクセスポイント"),
  gas_valve: tr("Gas valve / heater point", "燃气接口 / 燃气热水器位", "燃氣接口 / 燃氣熱水爐位", "ガス栓・ガス給湯器電源"),
  flue_valve: tr("Kitchen flue check valve", "厨房烟道止逆阀", "廚房煙道止逆閥", "キッチン排気逆止弁"),
  robot_dock: tr("Robot vacuum water/power dock", "扫地机上下水基站", "掃地機上下水基站", "ロボット掃除機給排水基地"),
  smart_toilet: tr("Smart toilet IP44 socket", "智能马桶防溅插座", "智能馬桶防濺插座", "温水洗浄便座コンセント"),
  erv_unit: tr("Whole-home ERV host power", "全屋新风 ERV 主机电源", "全屋新風 ERV 主機電源", "全熱交換換気 ERV 電源"),
  pet_litter_socket: tr("Auto litter-box splash socket", "自动猫砂盆防溅插座", "自動貓砂盆防濺插座", "自動猫トイレ防滴コンセント"),
  pet_feed_socket: tr("Pet water/feeder anti-chew socket", "自动饮水/喂食防咬低位插座", "自動飲水/餵食防咬低位插座", "自動給水・給餌器 防噛コンセント"),
  pet_dryer_socket: tr("Pet dryer / purifier socket", "宠物烘干/除毛净化器插座", "寵物烘乾/除毛淨化器插座", "ペット乾燥・空気清浄機コンセント"),
};

export const CLASS_LABEL: Record<CircuitClass, I18n> = {
  lighting: tr("Lighting", "照明", "照明", "照明"),
  general: tr("Sockets", "普通插座", "普通插座", "一般コンセント"),
  kitchen: tr("Kitchen sockets", "厨房插座", "廚房插座", "キッチン"),
  bathroom: tr("Bathroom", "卫生间", "浴室", "浴室"),
  laundry: tr("Laundry", "洗衣", "洗衣", "洗濯"),
  ac: tr("Air-con", "空调", "冷氣", "エアコン"),
  water_heater: tr("Water heater", "热水器", "熱水爐", "給湯器"),
  hob: tr("Induction hob", "电磁炉", "電磁爐", "IHコンロ"),
  oven: tr("Oven", "烤箱", "焗爐", "オーブン"),
  data: tr("Network (low voltage)", "网络（弱电）", "網絡（弱電）", "LAN（弱電）"),
};

/** 2D 平面图、墙面展开图与 3D 透视共用的回路配色表 */
export const CLASS_COLOUR: Record<CircuitClass, string> = {
  lighting: "#b7861f", general: "#3d5a40", kitchen: "#b23a26", bathroom: "#205baa", laundry: "#6b4fa0",
  ac: "#137564", water_heater: "#d57527", hob: "#8a2b4f", oven: "#7a5a2e", data: "#7c3aed",
};
