// 品类级「本地做 vs 国内运」建议：业主真正的大决策不是单件家具，而是哪些品类值得跨境。
// 内容按新加坡组屋 / 公寓的常见情况写（示意建议，不构成施工意见）；其他市场参考同一套逻辑。
import { isDomesticMarket } from "./markets";
import type { I18n } from "./types";

export type AdvisoryVerdict = "local" | "import" | "either";
export type Advisory = { id: string; name: I18n; verdict: AdvisoryVerdict; why: I18n; tip: I18n };

export const ADVISORIES: Advisory[] = [
  {
    id: "carpentry",
    name: { en: "Built-in carpentry (wardrobes, kitchen cabinets)", "zh-Hans": "定制柜（衣柜、橱柜）", "zh-Hant": "訂造櫃（衣櫃、廚櫃）", ja: "造作家具（クローゼット・キッチンキャビネット）" },
    verdict: "local",
    why: {
      en: "Built-ins must fit uneven walls and beams on site; local carpenters measure, install and warrant the fit. Imported custom cabinets risk gaps you cannot fix cheaply, and HDB renovation works must go through registered contractors.",
      "zh-Hans": "定制柜要现场量尺、迁就墙身和梁位，本地木工负责安装和保修；进口定制柜一旦尺寸不合，补救成本很高。组屋装修还须由注册承包商施工。",
      "zh-Hant": "訂造櫃要現場度尺、遷就牆身同樑位，本地木工負責安裝同保養；進口訂造櫃一旦尺寸不合，補救成本好高。組屋裝修仲要由註冊承建商施工。",
      ja: "造作家具は現場の壁・梁の歪みに合わせて採寸・施工・保証が必要。輸入品は寸法が合わない時の修正費が高く、HDBの改装は登録業者経由が義務です。",
    },
    tip: {
      en: "Get 2–3 local quotes per foot run; use the renovation quote check to compare against your floor plan's usable wall length.",
      "zh-Hans": "拿 2–3 家本地报价按英尺比；用「核对装修报价」对着户型可用墙长查有没有多报。",
      "zh-Hant": "攞 2–3 間本地報價按英尺比；用「核對裝修報價」對住戶型可用牆長查有冇多報。",
      ja: "現地2〜3社からフィート単価の見積を取り、「装修报价核对」で間取りの有効壁長と照合しましょう。",
    },
  },
  {
    id: "loose",
    name: { en: "Loose furniture (sofas, beds, tables, chairs)", "zh-Hans": "活动家具（沙发、床、桌椅）", "zh-Hant": "活動傢俬（梳化、床、枱櫈）", ja: "置き家具（ソファ・ベッド・テーブル・椅子）" },
    verdict: "import",
    why: {
      en: "The biggest price gap (often 40–60% below local retail), standard sizes, knock-down packing ships well. This is what the whole tool is built for.",
      "zh-Hans": "价差最大（常比本地零售低 4–6 成），尺寸标准、拆装包装适合海运——这正是本工具的主场。",
      "zh-Hant": "價差最大（常比本地零售低 4–6 成），尺寸標準、拆裝包裝適合海運——呢個正係本工具嘅主場。",
      ja: "価格差が最も大きく（現地小売の4〜6割安も）、標準寸法・分解梱包で海上輸送に適します。このツールの本領です。",
    },
    tip: {
      en: "Check door / lift access and mattress sizes before ordering; ask for real photos before paying the balance.",
      "zh-Hans": "下单前查进门进电梯尺寸和床垫规格；付尾款前要实拍照片确认。",
      "zh-Hant": "落單前查入門入𨋢尺寸同床褥規格；俾尾數前要實拍相確認。",
      ja: "発注前に玄関・エレベーターの寸法とマットレス規格を確認。残金支払い前に実物写真で確認を。",
    },
  },
  {
    id: "lighting",
    name: { en: "Lighting", "zh-Hans": "灯具", "zh-Hant": "燈具", ja: "照明" },
    verdict: "import",
    why: {
      en: "Zhongshan Guzhen is the lighting capital — huge range at low prices. But every fixture needs the local safety certification (Safety Mark in SG) and installation by a licensed electrician (LEW).",
      "zh-Hans": "中山古镇是灯都，款式多价格低。但每件都要当地安全认证（新加坡 Safety Mark），并由持牌电工（LEW）安装。",
      "zh-Hant": "中山古鎮係燈都，款式多價錢低。但每件都要當地安全認證（新加坡 Safety Mark），並由持牌電工（LEW）安裝。",
      ja: "中山古鎮は照明の産地で、種類が豊富・安価。ただし各器具に現地の安全認証（SGはSafety Mark）が必要で、設置は有資格電気工事士（LEW）が行います。",
    },
    tip: {
      en: "Only order from factories that can provide the certification and 230V drivers; budget for the LEW's installation and testing.",
      "zh-Hans": "只向能提供认证和 230V 驱动的工厂下单；预算里留持牌电工的安装和测试费。",
      "zh-Hant": "只向能提供認證同 230V 驅動嘅工廠落單；預算留持牌電工嘅安裝同測試費。",
      ja: "認証と230Vドライバーを出せる工場からのみ発注。LEWの設置・試験費用を予算に組みましょう。",
    },
  },
  {
    id: "mattress",
    name: { en: "Mattresses", "zh-Hans": "床垫", "zh-Hant": "床褥", ja: "マットレス" },
    verdict: "either",
    why: {
      en: "Firmness is personal — try locally first. Local brands discount heavily during sales; imported ones are cheaper but check the size (SG Queen is 152×190, not 150×200) and natural-fibre quarantine rules.",
      "zh-Hans": "软硬度很个人，建议先在本地试躺。本地品牌大促折扣大；进口的便宜但要核对尺寸（新加坡 Queen 152×190，不是 150×200）和天然纤维检疫。",
      "zh-Hant": "軟硬度好個人，建議先喺本地試瞓。本地品牌大促折扣大；進口嘅平但要核對尺寸（新加坡 Queen 152×190，唔係 150×200）同天然纖維檢疫。",
      ja: "硬さは好みなので、まず現地で試し寝を。現地ブランドはセール割引が大きく、輸入品は安いものの寸法（SGクイーンは152×190、150×200ではない）と天然繊維の検疫を確認。",
    },
    tip: {
      en: "If importing, confirm the exact internal size and the return policy for firmness mismatch; the bed frame must match too.",
      "zh-Hans": "进口的话确认准确内尺寸和软硬不合适的退换政策；床架内框也要跟着对。",
      "zh-Hant": "進口嘅話確認準確內尺寸同軟硬唔啱嘅退換政策；床架內框都要跟住對。",
      ja: "輸入する場合は正確な内寸と硬さが合わない場合の返品ポリシーを確認。ベッドフレームの内寸も合わせましょう。",
    },
  },
  {
    id: "appliances",
    name: { en: "Appliances (fridge, washer, aircon)", "zh-Hans": "家电（冰箱、洗衣机、空调）", "zh-Hant": "家電（雪櫃、洗衣機、冷氣）", ja: "家電（冷蔵庫・洗濯機・エアコン）" },
    verdict: "local",
    why: {
      en: "Warranty, after-sales service, voltage/plug compliance and Safety Mark all favour local purchase; the price gap is small and installation (especially aircon) is regulated.",
      "zh-Hans": "保修、售后、电压插头合规和 Safety Mark 都倾向本地买；价差小，空调等安装还受管制。",
      "zh-Hant": "保養、售後、電壓插頭合規同 Safety Mark 都傾向本地買；價差細，冷氣等安裝仲受管制。",
      ja: "保証・アフターサービス・電圧/プラグ適合・Safety Markのすべてで現地購入が有利。価格差は小さく、エアコン等の設置は規制対象です。",
    },
    tip: {
      en: "Buy during local sales (Great Singapore Sale, year-end promos); extended warranty is usually worth it for big-ticket items.",
      "zh-Hans": "等本地大促（GSS、年底促销）买；大件加购延保通常划算。",
      "zh-Hant": "等本地大促（GSS、年底促銷）買；大件加購延保通常划算。",
      ja: "現地セール（GSS・年末促销）で購入。大型家電は延長保証が概ね割安です。",
    },
  },
  {
    id: "curtains",
    name: { en: "Curtains & blinds", "zh-Hans": "窗帘", "zh-Hant": "窗簾", ja: "カーテン・ブラインド" },
    verdict: "local",
    why: {
      en: "Measure-and-install packages are competitive locally; fabric colour and drape need to be seen in person, and fixing a mis-measured imported set costs more than the saving.",
      "zh-Hans": "本地包量尺安装的价格很有竞争力；布料颜色和垂感要现场看，进口尺寸量错一次的补救比省下的还贵。",
      "zh-Hant": "本地包度尺安裝嘅價錢好有競爭力；布料顏色同垂感要現場睇，進口尺寸度錯一次嘅補救比慳落嘅仲貴。",
      ja: "現地は採寸・設置込みのパッケージが競争力あり。布の色・ドレープは実物確認が必要で、輸入品の採寸ミスは節約額を上回る修正費になります。",
    },
    tip: {
      en: "Compare local per-foot packages; if importing, have the local installer measure first and order to their numbers.",
      "zh-Hans": "比本地按英尺的套餐；真要进口，先让本地安装商量尺，按他们的数字下单。",
      "zh-Hant": "比本地按英尺嘅套餐；真要進口，先讓本地安裝商度尺，按佢哋嘅數字落單。",
      ja: "現地のフィート単価パッケージと比較。輸入する場合は現地の設置業者に採寸してもらい、その数値で発注を。",
    },
  },
  {
    id: "flooring",
    name: { en: "Flooring & tiles", "zh-Hans": "地板、瓷砖", "zh-Hant": "地板、瓷磚", ja: "床材・タイル" },
    verdict: "local",
    why: {
      en: "Heavy and bulky — freight eats the price gap. Installation warranty and HDB-approved materials matter, and your renovation contractor already sources them.",
      "zh-Hans": "又重又占体积，运费吃掉价差；安装保修和组屋认可材料更重要，装修公司本来就包料。",
      "zh-Hant": "又重又佔體積，運費食咗價差；安裝保養同組屋認可材料更重要，裝修公司本來就包料。",
      ja: "重量・容積ともに大きく、運賃が価格差を消します。施工保証とHDB認可材料が重要で、改装業者がすでに調達します。",
    },
    tip: {
      en: "Leave flooring to the renovation contract; spend the import budget on loose furniture instead.",
      "zh-Hans": "地板留给装修合同；把进口预算花在活动家具上更值。",
      "zh-Hant": "地板留俾裝修合同；把進口預算花喺活動傢俬上更值。",
      ja: "床材は改装契約に任せ、輸入予算は置き家具に回す方が得です。",
    },
  },
];

/** 中国大陆国内自装品类建议：源头工厂直采（import = 工厂直采）vs 本地门店/工长采购（local） */
export const CN_ADVISORIES: Advisory[] = [
  {
    id: "carpentry",
    name: { en: "Custom cabinetry (wardrobes, kitchen cabinets)", "zh-Hans": "全屋定制柜（衣柜、橱柜）", "zh-Hant": "全屋訂造櫃（衣櫃、廚櫃）", ja: "オーダー収納（クローゼット・キッチン）" },
    verdict: "import",
    why: {
      en: "Foshan / regional factory-direct CNC cabinetry saves 35–50% over mall showrooms with transparent ENF board & PUR edge-banding specs, paired with local laser measuring and installation.",
      "zh-Hans": "佛山或周边源头板式厂直采 + 本地师傅复尺安装，透明核算投影/展开面积与 ENF 板材、PUR 封边和五金，常比大品牌展厅省 35%–50%，避开抽屉与见光板增项坑。",
      "zh-Hant": "源頭板式廠直採連本地複尺安裝，透明計清 ENF 板材、PUR 封邊與五金，比大型展廳省 35%–50%。",
      ja: "仏山等の工場直販CNC収納＋現地採寸施工なら、ENF等級・PURエッジ仕様を明示しつつショールーム比35〜50%節約できます。",
    },
    tip: {
      en: "Lock GB/T 39600 ENF grade, 9mm back panels, 1.0mm PUR edge banding, and hardware brand (DTC/Hettich/Blum) in writing before deposit.",
      "zh-Hans": "合同写明国标 GB/T 39600 ENF 级板材、9mm 插槽背板、1.0mm PUR 防潮封边与五金品牌，并索取 CNC 排料清单核对。",
      "zh-Hant": "合約寫明國標 ENF 級板材、9mm 背板、1.0mm PUR 封邊同五金品牌。",
      ja: "ENF等級・9mm背板・1.0mm PURエッジ・金物ブランドを契約書に明記しましょう。",
    },
  },
  {
    id: "loose",
    name: { en: "Loose furniture (sofas, beds, dining tables)", "zh-Hans": "成品活动家具（沙发、床、餐桌椅）", "zh-Hant": "成品活動傢俬（梳化、床、餐枱櫈）", ja: "置き家具（ソファ・ベッド・ダイニング）" },
    verdict: "import",
    why: {
      en: "Foshan Shunde / Dongguan / Ganzhou factory-direct loose furniture eliminates multi-layer showroom markups while offering direct domestic dedicated-line delivery & upstairs assembly.",
      "zh-Hans": "佛山顺德、东莞厚街、江西赣州等产业带工厂直发，省去卖场租金与多层代理加价，走国内家具专线包送货上楼安装且零关税。",
      "zh-Hant": "佛山順德、東莞厚街等產業帶工廠直發，走國內專線包送裝上樓，性價比最高。",
      ja: "仏山順徳・東莞等の産地工場から国内専用便で直送・搬入組立でき、店舗マージンを大幅に削減できます。",
    },
    tip: {
      en: "Order fabric/veneer swatches via SF Express first, confirm elevator depth for large sofas, and inspect corners before signing.",
      "zh-Hans": "下单前先顺丰寄面料/木皮小样核对色差，大件沙发量好电梯进深与入户门宽，出厂前要实拍验货照。",
      "zh-Hant": "落單前先寄色卡小樣，大件梳化度清𨋢深，出貨前要實拍驗貨相。",
      ja: "先に生地・突板サンプルを取り寄せ、エレベーター奥行と玄関幅を確認のうえ出荷前写真をチェックしましょう。",
    },
  },
  {
    id: "lighting",
    name: { en: "Lighting & magnetic tracks", "zh-Hans": "全屋灯具与无主灯轨道", "zh-Hant": "全屋燈具與無主燈軌道", ja: "照明器具・マグネットトラック" },
    verdict: "import",
    why: {
      en: "Zhongshan Guzhen factories offer huge price advantages on Ra≥95 anti-glare downlights, magnetic tracks, and decorative pendants; all natively 220V GB-compliant.",
      "zh-Hans": "中山古镇源头厂直采高显指（Ra≥95）防眩射灯、磁吸轨道与装饰主灯，国内 220V 直用无需改压换插头，比线下灯城便宜一半以上。",
      "zh-Hant": "中山古鎮源頭廠直採高顯指射燈與磁吸軌道，國內 220V 直用，價差顯著。",
      ja: "中山古鎮の工場直販で高演色（Ra≥95）照明やトラックを安価に調達でき、中国220V仕様でそのまま使えます。",
    },
    tip: {
      en: "Verify mandatory CCC (3C) certification, flicker-free drivers, and consistent 3000K/3500K/4000K colour temperature across rooms.",
      "zh-Hans": "认准国家强制 CCC（3C）认证、无可视频闪驱动与全屋统一色温（如客餐 3500K / 卧室 3000K），收货逐盏通电验色。",
      "zh-Hant": "認準 3C 認證、無頻閃驅動與全屋統一色溫，收貨逐盞試燈。",
      ja: "3C認証・フリッカーレス電源と部屋ごとの色温度統一を確認してください。",
    },
  },
  {
    id: "mattress",
    name: { en: "Mattresses", "zh-Hans": "床垫", "zh-Hant": "床褥", ja: "マットレス" },
    verdict: "either",
    why: {
      en: "Standard Chinese sizes (1.5×2.0m / 1.8×2.0m) match all domestic bed frames; try firmness in person first, then compare factory-direct vs flagship e-commerce promos.",
      "zh-Hans": "国内标准 1.5×2.0m / 1.8×2.0m 尺码通用，无跨国尺寸错配；建议先去门店试躺软硬度，再比源头代工厂与电商大促官旗价。",
      "zh-Hant": "國內標準尺碼通用，先試瞓軟硬度再對比源頭廠與電商大促價。",
      ja: "中国標準サイズ（150/180×200cm）で統一されているため、店舗で硬さを試してから工場直販やECセールを比較するのが最適です。",
    },
    tip: {
      en: "Check 100-day trial return policy, breathable edge support, and zero-glue / low-VOC certification.",
      "zh-Hans": "优先选支持试睡退换、可拆洗外套且明确无胶水/低 VOC 环保报告的款式。",
      "zh-Hant": "優先揀支持試睡退換與低 VOC 環保報告嘅款式。",
      ja: "お試し期間や低VOC環境証明の有無を確認してください。",
    },
  },
  {
    id: "appliances",
    name: { en: "Major appliances (HVAC, fridge, washer, kitchen)", "zh-Hans": "大家电（空调、冰箱、洗烘、烟灶）", "zh-Hant": "大家電（冷氣、雪櫃、洗烘、煙灶）", ja: "大型家電（空調・冷蔵庫・洗濯機）" },
    verdict: "local",
    why: {
      en: "Official brand channels & national trade-in subsidies (国补) provide nationwide warranty, free brand installation, and exact embedded cutout drawings before carpentry.",
      "zh-Hans": "品牌官旗 / 京东自营叠加「国补」以旧换新价格透明，全国联保与官方免费上门安装更省心，且可提前拿精确嵌入式开孔尺寸给木工和定制厂。",
      "zh-Hant": "品牌官旗疊加以舊換新補貼，全國聯保兼官方免費安裝，並可提前攞精準嵌入尺寸。",
      ja: "公式チャネルや買い替え補助金（国補）利用で全国保証と公式設置が受けられ、造作前の正確な開口寸法も入手できます。",
    },
    tip: {
      en: "Lock fridge/dishwasher/oven models BEFORE water-electric rough-in and cabinet measuring so sockets and vents align.",
      "zh-Hans": "水电定位和定制复尺前先定好冰箱、洗碗机、蒸烤箱型号，留足散热缝与水电点位。",
      "zh-Hant": "水電定位同訂造複尺前先定好家電型號，留足散熱位同插座。",
      ja: "電気配管と収納採寸の前に家電型番を確定し、放熱隙間とコンセント位置を合わせましょう。",
    },
  },
  {
    id: "curtains",
    name: { en: "Curtains & motorized tracks", "zh-Hans": "窗帘与电动轨道", "zh-Hant": "窗簾與電動路軌", ja: "カーテン・電動レール" },
    verdict: "either",
    why: {
      en: "Shaoxing Keqiao factory-direct curtains are very affordable when ordered with accurate post-ceiling measurements; local shops are convenient if you want full measure-and-hang service.",
      "zh-Hans": "吊顶与窗帘盒完工后按精确高度找绍兴柯桥源头网购性价比极高；若有多层挑空或异形窗，本地窗帘店包上门量尺挂装更省心。",
      "zh-Hant": "柯橋源頭直購性價比高；挑空或異形窗選本地包量尺安裝更省心。",
      ja: "紹興柯橋からの直販は割安ですが、吹き抜け窓や特殊形状は現地採寸・施工付きが安心です。",
    },
    tip: {
      en: "Pre-wire 220V sockets inside curtain pelmets during electrical rough-in and confirm track width (double track ≥ 20cm).",
      "zh-Hans": "水电阶段在窗帘盒内预留 220V 电动窗帘插座，双轨窗帘盒净宽留足 ≥ 20cm。",
      "zh-Hant": "水電階段於窗簾盒預留電源，雙軌盒淨闊留足 ≥ 20cm。",
      ja: "電気工事段階でカーテンボックス内に電源を確保し、ダブルレール幅20cm以上を取ってください。",
    },
  },
  {
    id: "flooring",
    name: { en: "Tiles & flooring", "zh-Hans": "瓷砖与木地板", "zh-Hant": "磁磚與木地板", ja: "タイル・フローリング" },
    verdict: "local",
    why: {
      en: "While Foshan tiles are famous, heavy pallets incur upstairs carry fees and single-box replenishment delays; local brand dealers or vetted Foshan local-warehouse reps simplify returns & breakage replacement.",
      "zh-Hans": "瓷砖与地板自重大、搬楼费高且瓦工铺贴常需临时补砖或退整箱余砖，优先选本地瓷砖仓/品牌落地服务商（广东佛山优等品产地批号同样可查）。",
      "zh-Hant": "磁磚地板重且常需補貨退貨，優先選本地倉或包送貨上樓補片嘅服務商。",
      ja: "重量物で搬入費や端数補充が発生しやすいため、現場近くで即日補充・返品対応できる地元業者や産地倉庫便が安心です。",
    },
    tip: {
      en: "Order 8–10% extra tile wastage, check same batch/shade numbers on arrival, and pick UFH-rated engineered/SPC flooring in heated northern homes.",
      "zh-Hans": "瓷砖按实测面积加 8%–10% 损耗下单，收货核对同批号同色号；北方地暖家庭优先地暖专用实木复合或 SPC 锁扣地板。",
      "zh-Hant": "磁磚加 8%–10% 損耗並核對同批號；北方地暖優先地暖專用地板。",
      ja: "タイルは8〜10%の予備を見て同一ロットを確認。北部床暖房住宅では床暖対応材を選びましょう。",
    },
  },
];

export function advisoriesForMarket(market?: string): Advisory[] {
  return isDomesticMarket(market) ? CN_ADVISORIES : ADVISORIES;
}