// 术语白话：界面、预算算法、检查提示和看山师傅的回复里会出现的外贸 / 物流 / 电工术语，
// 每个都配一句大白话解释。界面上自动给第一次出现的术语加下划线，点一下看解释。
import type { I18n, Lang } from "./types";

export type Term = { id: string; label: I18n; plain: I18n; forms: string[] };

const I = (en: string, hans: string, hant: string, ja: string): I18n => ({ en, "zh-Hans": hans, "zh-Hant": hant, ja });

export const GLOSSARY: Term[] = [
  {
    id: "lcl", forms: ["LCL", "拼箱", "混載", "shared container"],
    label: I("LCL (shared container)", "拼箱", "拼箱", "混載（LCL）"),
    plain: I(
      "Your furniture shares a container with other people's goods. You pay by volume (per m³), so it suits small orders — but there are minimum charges and more handling.",
      "你的家具和别人的货拼在同一个集装箱里，按体积（每立方米）付运费。货少时划算，但有最低收费，装卸次数也多一些。",
      "你啲傢俬同其他人嘅貨拼喺同一個貨櫃，按體積（每立方米）俾運費。貨少就抵，但有最低收費，搬上搬落次數多啲。",
      "他の荷主の荷物と同じコンテナに積む方法。容積（1 m³ あたり）で払うので少量向きですが、最低料金があり積み替えも増えます。",
    ),
  },
  {
    id: "fcl", forms: ["FCL", "整柜", "整櫃", "own container", "貸切コンテナ", "20GP", "40HQ", "20 尺", "40 尺"],
    label: I("FCL (own container)", "整柜", "整櫃", "コンテナ貸切（FCL）"),
    plain: I(
      "You rent a whole container: 20GP holds about 28 m³ of furniture, 40HQ about 60 m³. One fixed price per box, sealed at the warehouse — cheaper than LCL once you have roughly 10 m³ or more.",
      "整个集装箱只装你的货：20 尺柜（20GP）约装 28 立方米家具，40 尺高柜（40HQ）约 60 立方米。按柜一口价，在仓库封箱直达；货量大约超过 10 立方米就比拼箱便宜。",
      "成個貨櫃只裝你啲貨：20 尺櫃（20GP）大約裝 28 立方米傢俬，40 尺高櫃（40HQ）大約 60 立方米。按櫃一口價，喺倉封櫃直送；貨量大約超過 10 立方米就平過拼箱。",
      "コンテナ 1 本を丸ごと借りる方法。20GP は家具約 28 m³、40HQ は約 60 m³。1 本単位の定額で、目安として 10 m³ 以上なら混載より安くなります。",
    ),
  },
  {
    id: "cbm", forms: ["CBM", "m³", "立方米", "立方メートル"],
    label: I("CBM (cubic metre)", "立方米（CBM）", "立方米（CBM）", "立方メートル（CBM）"),
    plain: I(
      "Shipping volume of the packed cartons: length × width × height in metres. A 3-seat sofa in its box is about 1.5 m³.",
      "打包后纸箱的体积：长 × 宽 × 高（米）。一张三人沙发打包后大约 1.5 立方米。海运按这个计费。",
      "打包後紙箱嘅體積：長 × 闊 × 高（米）。一張三人梳化打包後大約 1.5 立方米。海運按呢個計錢。",
      "梱包した箱の体積（縦×横×高さ、メートル）。3 人掛けソファは梱包後で約 1.5 m³。海上運賃はこれで決まります。",
    ),
  },
  {
    id: "ispm15", forms: ["ISPM-15", "ISPM15", "IPPC"],
    label: I("ISPM-15", "ISPM-15", "ISPM-15", "ISPM-15"),
    plain: I(
      "International rule for wooden crates and pallets: the wood must be heat-treated or fumigated and stamped with the IPPC mark, or customs can refuse or destroy the packaging.",
      "木箱、木托盘的国际检疫标准：木头要经过热处理或熏蒸，并打上 IPPC 标记（一个小麦穗图案）。没有的话，目的地海关可能拒收或销毁包装。",
      "木箱、木卡板嘅國際檢疫標準：木要經過熱處理或者熏蒸，再蓋上 IPPC 標記（一個麥穗圖案）。冇嘅話，目的地海關可能拒收或者銷毀包裝。",
      "木箱・木製パレットの国際基準。熱処理か燻蒸をして IPPC マーク（麦の穂）を押す必要があり、ないと税関で受け取り拒否や廃棄になることがあります。",
    ),
  },
  {
    id: "moq", forms: ["MOQ", "起订量", "起訂量", "最小発注数"],
    label: I("MOQ (minimum order)", "起订量（MOQ）", "起訂量（MOQ）", "最小発注数（MOQ）"),
    plain: I(
      "The smallest quantity a factory will make. Many factories have an MOQ for custom colours or sizes; for one family's order, ask whether they accept 1 piece or charge extra.",
      "工厂最少接多少件。很多工厂对定制颜色、尺寸有起订量；一家人只买一两件时，要问清楚能不能做 1 件，或者要加多少钱。",
      "工廠最少接幾多件。好多工廠對訂造顏色、尺寸有起訂量；一家人淨係買一兩件，要問清楚做唔做 1 件，或者要加幾多錢。",
      "工場が受ける最小数量。色やサイズの特注には MOQ があることが多いので、1 点だけでも作れるか、追加料金がいくらかを確認しましょう。",
    ),
  },
  {
    id: "rfq", forms: ["RFQ", "询价单", "詢價單", "見積依頼"],
    label: I("RFQ (request for quotation)", "询价单（RFQ）", "詢價單（RFQ）", "見積依頼書（RFQ）"),
    plain: I(
      "A written list you send to a factory: what you want, sizes, materials, quantity, packing and delivery. The factory replies with prices and terms.",
      "发给工厂的书面清单：要什么款、尺寸、材料、数量、怎么包装、送到哪里。工厂按这个回报价和条件。",
      "發俾工廠嘅書面清單：要咩款、尺寸、物料、數量、點包裝、送去邊。工廠按呢個回報價同條件。",
      "工場に送る依頼書。品物・寸法・素材・数量・梱包・納品先を書き、工場が価格と条件を返します。",
    ),
  },
  {
    id: "landed", forms: ["landed cost", "landed total", "到岸价", "到岸價", "到着までの概算費用"],
    label: I("Landed cost", "到岸价", "到岸價", "到着コスト"),
    plain: I(
      "Everything you pay until the furniture is in your home: factory price + trucking + sea freight + insurance + import duty + sales tax + delivery and assembly.",
      "家具送进家门之前要付的全部钱：出厂价 + 国内拖车 + 海运 + 保险 + 进口关税 + 销售税 + 派送安装。",
      "傢俬送入屋之前要俾嘅全部錢：出廠價 + 內地拖車 + 海運 + 保險 + 入口關稅 + 銷售稅 + 派送安裝。",
      "家具が家に入るまでの総額：工場価格＋国内陸送＋海上運賃＋保険＋輸入関税＋消費税等＋配送・組立。",
    ),
  },
  {
    id: "exfactory", forms: ["ex-factory", "出厂价", "出廠價", "工場出荷価格"],
    label: I("Ex-factory price", "出厂价", "出廠價", "工場出荷価格"),
    plain: I(
      "The price at the factory gate, before any transport, tax or delivery.",
      "工厂门口的价格，还没算任何运费、税和派送。",
      "工廠門口嘅價錢，未計任何運費、稅同派送。",
      "工場での引き渡し価格。運賃・税・配送は含みません。",
    ),
  },
  {
    id: "consolidation", forms: ["consolidation warehouse", "集货仓", "集貨倉", "混載倉庫"],
    label: I("Consolidation warehouse", "集货仓", "集貨倉", "混載倉庫"),
    plain: I(
      "A warehouse near Guangzhou / Foshan run by the freight forwarder. Each factory delivers there; your goods are checked, counted and loaded together.",
      "货代在广州、佛山附近的仓库。各家工厂把货送到这里，点数、拍照后一起装柜。",
      "貨代喺廣州、佛山附近嘅倉。各間工廠將貨送去呢度，點數、影相之後一齊上櫃。",
      "フォワーダーが広州・仏山近郊に持つ倉庫。各工場の品物をここに集め、数量確認・撮影してまとめて積み込みます。",
    ),
  },
  {
    id: "forwarder", forms: ["freight forwarder", "forwarder", "货代", "貨代", "フォワーダー"],
    label: I("Freight forwarder", "货代", "貨代", "フォワーダー"),
    plain: I(
      "The company that arranges shipping for you: booking the ship, export papers, customs and often delivery at the other end.",
      "替你安排运输的公司：订船、出口报关单证、目的地清关，很多也负责送货上门。",
      "幫你安排運輸嘅公司：訂船、出口報關文件、目的地清關，好多都包送貨上門。",
      "輸送を手配する会社。船の予約・輸出書類・通関、配送までまとめて請け負うことも多いです。",
    ),
  },
  {
    id: "customs", forms: ["customs clearance", "清关", "清關", "通関"],
    label: I("Customs clearance", "清关", "清關", "通関"),
    plain: I(
      "Declaring the goods to customs when they arrive and paying duty and tax so they can be released. Usually done by the forwarder or a customs broker.",
      "货到港后向海关申报、交关税和税费，海关放行才能提货。一般由货代或报关行代办。",
      "貨到港之後向海關申報、交關稅同稅，海關放行先可以攞貨。一般由貨代或者報關行代辦。",
      "到着後に税関へ申告し、関税・税金を払って引き取れるようにする手続き。通常はフォワーダーや通関業者が代行します。",
    ),
  },
  {
    id: "duty", forms: ["import duty", "关税", "關稅", "関税"],
    label: I("Import duty", "关税", "關稅", "関税"),
    plain: I(
      "A tax on imported goods, a percentage of their value (often including freight). Many countries charge 0% on furniture; some charge much more for goods made in China.",
      "进口货物要交的税，按货值（通常含运费）的百分比算。很多国家家具关税是 0，也有国家对中国产家具加征很高。",
      "入口貨物要交嘅稅，按貨值（通常連運費）嘅百分比計。好多國家傢俬關稅係 0，亦有國家對中國產傢俬加徵好高。",
      "輸入品にかかる税で、貨物価格（通常は運賃込み）の何％かで計算します。家具は 0% の国も多い一方、中国製に高い税をかける国もあります。",
    ),
  },
  {
    id: "salestax", forms: ["GST", "VAT", "sales tax", "销售税", "銷售稅", "消費税等"],
    label: I("GST / VAT / sales tax", "销售税（GST / VAT）", "銷售稅（GST / VAT）", "消費税等（GST / VAT）"),
    plain: I(
      "The local consumption tax, charged at import on goods + freight + duty — the same tax you would pay in a local shop.",
      "当地的消费税，进口时按（货值 + 运费 + 关税）收，和在本地商店买东西交的是同一种税。",
      "當地嘅消費稅，入口時按（貨值 + 運費 + 關稅）收，同喺本地舖頭買嘢交嘅係同一種稅。",
      "現地の消費税。輸入時に（商品＋運賃＋関税）に対してかかり、店で買うときと同じ税です。",
    ),
  },
  {
    id: "lead", forms: ["lead time", "交期", "納期"],
    label: I("Lead time", "交期", "交期", "納期"),
    plain: I(
      "How long the factory needs to make your order, counted from the day they receive your deposit.",
      "工厂做好你的货要多久，从收到定金那天算起。",
      "工廠做好你啲貨要幾耐，由收到訂金嗰日計起。",
      "手付金を受け取ってから工場が製作を終えるまでの日数。",
    ),
  },
  {
    id: "deposit", forms: ["deposit", "定金", "訂金", "手付金", "尾款"],
    label: I("Deposit / balance", "定金 / 尾款", "訂金 / 尾數", "手付金 / 残金"),
    plain: I(
      "You usually pay a deposit (often 30%) to start production and the balance (70%) after the goods pass inspection. Avoid paying most of the money before you see the finished goods.",
      "一般先付定金（常见 30%）让工厂开工，验货合格后再付尾款（70%）。尽量别在看到成品前付大部分货款。",
      "一般先俾訂金（通常 30%）等工廠開工，驗貨合格之後先俾尾數（70%）。盡量唔好喺見到成品之前俾大部分貨款。",
      "通常は手付金（30% 程度）で製作開始、検品合格後に残金（70%）を払います。完成品を確認する前に大半を払うのは避けましょう。",
    ),
  },
  {
    id: "qc", forms: ["inspection", "验货", "驗貨", "検品"],
    label: I("Pre-shipment inspection", "验货", "驗貨", "出荷前検品"),
    plain: I(
      "Checking the finished goods before they leave the factory: sizes, colour, hardware, packing. Done by you over video, or by a paid inspection company.",
      "货出厂前检查成品：尺寸、颜色、五金、包装。可以视频验货，也可以请第三方验货公司。",
      "貨出廠前檢查成品：尺寸、顏色、五金、包裝。可以視像驗貨，亦可以請第三方驗貨公司。",
      "出荷前に完成品の寸法・色・金具・梱包を確認すること。ビデオ通話で自分で見るか、検品会社に依頼します。",
    ),
  },
  {
    id: "fumigation", forms: ["fumigation", "熏蒸", "燻蒸", "heat-treatment", "热处理", "熱處理"],
    label: I("Fumigation / heat treatment", "熏蒸 / 热处理", "熏蒸 / 熱處理", "燻蒸・熱処理"),
    plain: I(
      "Killing insects and larvae in wood, rattan or bamboo before export, with gas or heat. The certificate travels with the shipping papers.",
      "出口前用药剂或高温处理木头、藤、竹，杀死里面的虫和虫卵。处理证明要和船务文件放在一起。",
      "出口前用藥劑或者高溫處理木、藤、竹，殺死入面啲蟲同蟲卵。處理證明要同船務文件放埋一齊。",
      "輸出前に薬剤や熱で木・ラタン・竹の虫や卵を駆除すること。証明書は船積書類と一緒に送ります。",
    ),
  },
  {
    id: "knockdown", forms: ["knock-down", "flat-packed", "拆装", "拆裝", "分解"],
    label: I("Knock-down (flat-packed)", "拆装件", "拆裝件", "分解梱包"),
    plain: I(
      "Furniture shipped in pieces and assembled at home. Fits through doors and lifts and takes less space in the container, but needs an installer.",
      "拆开运输、到家再组装的家具。容易进门进电梯，占柜子空间也少，但需要安装师傅。",
      "拆開運、到屋企先裝返嘅傢俬。易入門入𨋢，佔櫃位都少，但要安裝師傅。",
      "分解して運び、家で組み立てる家具。玄関やエレベーターを通りやすく容積も小さいですが、組立が必要です。",
    ),
  },
  {
    id: "cert", forms: ["Safety Mark", "RCM", "SAA", "PSE", "UL", "ETL", "SIRIM", "EMSD", "ESMA", "ECAS"],
    label: I("Electrical safety certificate", "电器安全认证", "電器安全認證", "電気用品の安全認証"),
    plain: I(
      "Lamps and other electrical items need the destination country's safety approval (Safety Mark in Singapore, RCM in Australia, PSE in Japan, UL/ETL in the US). Without it they may be stopped at customs or be unsafe.",
      "灯具和带电产品要有目的地的安全认证（新加坡 Safety Mark、澳洲 RCM、日本 PSE、美国 UL/ETL）。没有的话可能清不了关，也有安全隐患。",
      "燈具同帶電產品要有目的地嘅安全認證（新加坡 Safety Mark、澳洲 RCM、日本 PSE、美國 UL/ETL）。冇嘅話可能清唔到關，亦有安全隱患。",
      "照明などの電気製品には、仕向国の安全認証（シンガポール Safety Mark、豪州 RCM、日本 PSE、米国 UL/ETL）が必要です。ないと通関できなかったり危険だったりします。",
    ),
  },
  {
    id: "rcd", forms: ["RCD", "RCCB", "漏电保护", "漏電保護", "漏電遮断器"],
    label: I("RCD (residual-current device)", "漏电保护（RCD）", "漏電保護（RCD）", "漏電遮断器（RCD）"),
    plain: I(
      "A switch in the panel that cuts power within milliseconds if current leaks to earth — for example through a person. Required for wet areas and sockets in most countries.",
      "配电箱里的保护开关：电流一旦漏到地（比如经过人体），几毫秒内断电。大多数国家要求浴室、厨房和插座回路装。",
      "電箱入面嘅保護掣：電流一漏去地（例如經過人體），幾毫秒內斷電。大部分國家要求浴室、廚房同插座迴路裝。",
      "漏電を検知すると数ミリ秒で電気を止める分電盤の装置。多くの国で水回りやコンセント回路に必須です。",
    ),
  },
  {
    id: "drop", forms: ["voltage drop", "电压降", "電壓降", "電圧降"],
    label: I("Voltage drop", "电压降", "電壓降", "電圧降下"),
    plain: I(
      "Voltage lost along a long, thin cable. Too much drop makes appliances run poorly and cables warm — fixed with a thicker cable or a shorter route.",
      "电线又长又细时，沿路损失的电压。降得太多，电器工作不正常、电线发热，用粗一点的线或者缩短走线就能解决。",
      "電線又長又幼嗰陣，沿路損失嘅電壓。跌得太多，電器做唔正常、電線發熱，用粗啲嘅線或者縮短走線就得。",
      "細く長い電線で失われる電圧。大きすぎると機器の不調や発熱の原因になり、太い線や短い配線で解決します。",
    ),
  },
  {
    id: "antitip", forms: ["STURDY", "anti-tip", "防倾倒", "防傾倒", "転倒防止"],
    label: I("Anti-tip (STURDY)", "防倾倒（STURDY）", "防傾倒（STURDY）", "転倒防止（STURDY）"),
    plain: I(
      "Tall wardrobes, bookcases and chests can fall on a child who climbs them or pulls out drawers. Anti-tip kits fix them to the wall; in the US, clothing storage 27 in or taller must pass the STURDY tip-over test.",
      "高衣柜、书柜、斗柜在孩子攀爬或拉抽屉时可能翻倒砸到人。防倾倒件把柜子固定在墙上；美国规定 27 英寸以上的衣物收纳柜必须通过 STURDY 防倾倒测试。",
      "高衣櫃、書櫃、櫃桶櫃喺小朋友爬或者拉櫃桶時可能冧落嚟。防傾倒件將櫃鎖喺牆；美國規定 27 吋以上嘅衣物收納櫃要通過 STURDY 防傾倒測試。",
      "背の高いワードローブや本棚は、子どもがよじ登ったり引き出しを引いたりすると倒れることがあります。転倒防止金具で壁に固定します。米国では 27 インチ以上の衣類収納に STURDY 試験が必須です。",
    ),
  },
  {
    id: "cpc", forms: ["CPC", "Children's Product Certificate", "儿童产品证书", "兒童產品證書", "児童製品証明書"],
    label: I("CPC (Children's Product Certificate)", "儿童产品证书（CPC）", "兒童產品證書（CPC）", "児童製品証明書（CPC）"),
    plain: I(
      "A US certificate that a children's product (cribs, bunk beds, kids' furniture) passed the required safety tests at a CPSC-accepted lab. Without one, the product cannot be sold in the US.",
      "美国的儿童产品证书：证明婴儿床、上下铺、儿童家具等在 CPSC 认可的实验室通过了强制安全测试。没有证书的产品不能在美国销售。",
      "美國嘅兒童產品證書：證明嬰兒床、碌架床、兒童傢俬喺 CPSC 認可實驗室通過咗強制安全測試。冇證書嘅產品唔可以喺美國賣。",
      "米国の児童製品証明書。ベビーベッドや二段ベッドなどが CPSC 認定ラボで必要な安全試験に合格したことを示します。ないと米国で販売できません。",
    ),
  },
];

export const findTerm = (id: string) => GLOSSARY.find((t) => t.id === id);

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// 英文缩写要整词匹配（UL 不能匹配到 full 里），中日文不加边界
const pattern = (form: string) => (/^[A-Za-z0-9-]+$/.test(form) ? `(?<![A-Za-z0-9])${esc(form)}(?![A-Za-z0-9])` : esc(form));
const FORMS = GLOSSARY.flatMap((t) => t.forms.map((f) => ({ id: t.id, f }))).sort((a, b) => b.f.length - a.f.length);
const MATCHER = new RegExp(FORMS.map(({ f }) => pattern(f)).join("|"), "g");
const ID_OF = new Map(FORMS.map(({ id, f }) => [f.toLowerCase(), id]));

export type GlossPiece = string | { term: string; text: string };

/** 把一段文字切成普通文字和术语；每个术语只标第一次出现（seen 跨段共享） */
export function splitTerms(text: string, seen: Set<string> = new Set()): GlossPiece[] {
  const out: GlossPiece[] = [];
  let last = 0;
  for (const m of text.matchAll(MATCHER)) {
    const id = ID_OF.get(m[0].toLowerCase());
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push({ term: id, text: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** 一段（或几段）文字里出现了哪些术语 */
export function termsIn(...texts: string[]): Term[] {
  const seen = new Set<string>();
  for (const t of texts) splitTerms(t, seen);
  return GLOSSARY.filter((t) => seen.has(t.id));
}

/** 给智能体的术语表：回复里第一次出现时要用白话解释 */
export function glossaryPrompt(lang: Lang): string {
  return GLOSSARY.slice(0, 10).map((t) => `${t.label[lang]}: ${t.plain.en}`).join(" | ");
}
