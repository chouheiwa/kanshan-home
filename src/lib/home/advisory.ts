// 品类级「本地做 vs 国内运」建议：业主真正的大决策不是单件家具，而是哪些品类值得跨境。
// 内容按新加坡组屋 / 公寓的常见情况写（示意建议，不构成施工意见）；其他市场参考同一套逻辑。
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