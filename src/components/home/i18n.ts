import type { Lang } from "@/lib/home/types";

export const T = {
  title: { en: "Kanshan Home", "zh-Hant": "看山家裝", ja: "看山ホーム" },
  tagline: {
    en: "AI interior designer · furnished from China's Greater Bay Area factories",
    "zh-Hant": "AI 室內設計師 · 大灣區工廠直送全屋家具",
    ja: "AIインテリアデザイナー・中国大湾区の工場から家具を直送",
  },
  shipTo: { en: "Ship to", "zh-Hant": "送到", ja: "配送先" },
  tab3d: { en: "AI 3D design", "zh-Hant": "AI 3D 設計", ja: "AI 3Dデザイン" },
  home: { en: "Home", "zh-Hant": "戶型", ja: "間取り" },
  chatWelcome: { en: "Let’s plan your home", "zh-Hant": "一齊設計你嘅屋企", ja: "住まいを一緒に考えましょう" },
  chatWelcomeDetail: { en: "Tell me what you want to change, or attach your floor plan to start designing.", "zh-Hant": "講吓你想點裝，或者喺對話加張戶型圖。", ja: "変えたいところを教えてください。間取り図を添付して始めることもできます。" },
  chatExampleStyle: { en: "I want a warm Japandi home with light oak floors.", "zh-Hant": "我想要暖色日系原木風，配淺橡木地板。", ja: "明るいオークの床で、温かいジャパンディ風にしたいです。" },
  chatExampleBudget: { en: "Help me work out what to prioritize for my renovation budget.", "zh-Hant": "幫我諗吓裝修預算應該先用喺邊。", ja: "リフォーム予算の優先順位を一緒に考えてください。" },
  chatWorkspace: { en: "Your design workspace", "zh-Hant": "你嘅設計工作區", ja: "デザイン作業スペース" },
  workspaceDetails: { en: "Budget & items", "zh-Hant": "預算同清單", ja: "予算と家具一覧" },
  chatWorkspaceEmpty: { en: "Your floor plan, room views and service routes will appear here as we work through them in chat.", "zh-Hant": "對話入面整好嘅戶型、全景同水電走線會顯示喺呢度。", ja: "会話で作った間取り、パノラマ、給排水・電気の図面がここに表示されます。" },
  chatInterrupted: { en: "The reply was interrupted. Check this conversation and retry if needed.", "zh-Hant": "回覆中斷咗，請睇睇對話，有需要可以重試。", ja: "応答が中断されました。会話を確認して、必要なら再試行してください。" },
  sceneUnavailable: { en: "This browser could not open the 3D view.", "zh-Hant": "呢個瀏覽器開唔到 3D 畫面。", ja: "このブラウザで3D表示を開けませんでした。" },
  chatAttach: { en: "Floor plan", "zh-Hant": "戶型圖", ja: "間取り図" },
  continueAfterUpload: { en: "Continue my earlier design request using the floor plan I just attached.", "zh-Hant": "請用我啱啱加嘅戶型圖，繼續頭先嘅設計要求。", ja: "添付した間取り図で、先ほどのデザインの依頼を続けてください。" },
  previousPlan: { en: "previous plan", "zh-Hant": "舊戶型", ja: "以前の間取り" },
  uploadPlan: { en: "Import floor plan", "zh-Hant": "匯入戶型圖", ja: "間取り図を取り込む" },
  orPreset: { en: "Or choose a sample floor plan", "zh-Hant": "或者揀示意戶型", ja: "サンプルの間取りを選ぶ" },
  tabWalls: { en: "Wall review", "zh-Hant": "牆體核對", ja: "壁の確認" },
  tabPanorama: { en: "360° panorama", "zh-Hant": "360° 全景", ja: "360° パノラマ" },
  tabUtilities: { en: "Water & electrical", "zh-Hant": "水電走線", ja: "給排水・電気" },
  fullscreen: { en: "Fullscreen", "zh-Hant": "全螢幕", ja: "全画面" },
  renderPanorama: { en: "Export 360° image", "zh-Hant": "輸出 360° 全景圖", ja: "360°画像を書き出す" },
  panoramaHint: { en: "Drag to look around", "zh-Hant": "拖曳畫面睇四周", ja: "ドラッグで見回す" },
  room: { en: "Room", "zh-Hant": "房間", ja: "部屋" },
  chooseHome: { en: "Choose your floor plan", "zh-Hant": "揀你嘅戶型", ja: "間取りを選ぶ" },
  sampleFp: { en: "Sample floor plan (typical layout, hand-drawn)", "zh-Hant": "示意戶型（按常見格局手繪）", ja: "サンプル間取り（一般的な間取りを作図）" },
  switchFp: {
    en: "Switch floor plan? Placed furniture and service points will be cleared. This conversation will be kept.",
    "zh-Hant": "換戶型？會清除已擺好嘅傢俬同水電點位，保留對話。",
    ja: "間取りを切り替えますか？家具と設備の位置は消去され、会話は残ります。",
  },
  export: { en: "Shopping list & RFQ", "zh-Hant": "採購清單・詢價單", ja: "購入リスト・見積依頼" },
  demoData: {
    en: "Catalog, prices, freight and duty are sample data",
    "zh-Hant": "目錄、價格、運費、關稅均為示意數據",
    ja: "カタログ・価格・送料・関税はサンプルデータです",
  },
  vrOpen: { en: "Open home VR", "zh-Hant": "睇屋企實景", ja: "自宅のVRを開く" },
  vrAdd: { en: "Add home VR", "zh-Hant": "加入屋企實景", ja: "自宅のVRを追加" },
  vrEdit: { en: "Edit VR link", "zh-Hant": "編輯實景連結", ja: "VRリンクを編集" },
  vrShareLink: { en: "Realsee share link", "zh-Hant": "如視分享連結", ja: "Realseeの共有リンク" },
  vrSave: { en: "Save link", "zh-Hant": "儲存連結", ja: "リンクを保存" },
  vrRemove: { en: "Remove link", "zh-Hant": "移除連結", ja: "リンクを削除" },
  vrInvalid: { en: "Enter an HTTPS Realsee share link.", "zh-Hant": "請輸入 HTTPS 如視分享連結。", ja: "HTTPSのRealsee共有リンクを入力してください。" },
  vrSaveFailed: { en: "This browser could not save the link.", "zh-Hant": "呢個瀏覽器儲存唔到連結。", ja: "このブラウザにリンクを保存できませんでした。" },
  photo: { en: "Photo render", "zh-Hant": "生成效果圖", ja: "フォトリアル描画" },
  rendering: { en: "Rendering on server…", "zh-Hant": "伺服器渲染中…", ja: "サーバーで描画中…" },
  queued: { en: "Queued", "zh-Hant": "排隊中", ja: "待機中" },
  renderGo: { en: "Render", "zh-Hant": "開始渲染", ja: "描画する" },
  renderAgain: { en: "Render again", "zh-Hant": "重新渲染", ja: "もう一度" },
  qPreview: { en: "Preview", "zh-Hant": "預覽", ja: "プレビュー" },
  qFinal: { en: "HD", "zh-Hant": "高清", ja: "高画質" },
  renderFail: { en: "Render failed", "zh-Hant": "渲染失敗", ja: "描画に失敗" },
  renderHint: {
    en: "Rendered by Blender Cycles on the server — your browser just waits for the image.",
    "zh-Hant": "由伺服器上的 Blender Cycles 路徑追蹤渲染，瀏覽器只負責等圖。",
    ja: "サーバー上の Blender Cycles で描画します。ブラウザは画像を待つだけです。",
  },
  rendered: { en: "Ready", "zh-Hant": "已完成", ja: "完了" },
  download: { en: "Download PNG", "zh-Hant": "下載 PNG", ja: "PNG を保存" },
  exitPhoto: { en: "Back to design", "zh-Hant": "返回設計", ja: "設計に戻る" },
  viewTop: { en: "Top view", "zh-Hant": "俯視", ja: "真上から" },
  viewPersp: { en: "3D view", "zh-Hant": "立體", ja: "立体表示" },
  placeholder: { en: "Tell Kanshan what you need…", "zh-Hant": "同看山師傅講你想點裝…", ja: "看山にご要望を…" },
  send: { en: "Send", "zh-Hant": "發送", ja: "送信" },
  thinking: { en: "Kanshan is working…", "zh-Hant": "看山師傅諗緊…", ja: "看山が作業中…" },
  budget: { en: "Landed budget", "zh-Hant": "到岸預算", ja: "到着までの予算" },
  goods: { en: "Furniture (ex-factory)", "zh-Hant": "家具出廠價", ja: "家具（工場出荷価格）" },
  freight: { en: "Sea freight + delivery", "zh-Hant": "海運 + 派送", ja: "海上輸送＋配送" },
  lcl: { en: "shared container (LCL)", "zh-Hant": "拼箱", ja: "混載（LCL）" },
  fcl: { en: "own 20ft container", "zh-Hant": "20 尺整櫃", ja: "20ftコンテナ貸切" },
  compliance2: { en: "Checks before you order", "zh-Hant": "落單前要留意", ja: "発注前のチェック" },
  howCalc: { en: "Tap a line to see how it's calculated.", "zh-Hant": "撳每一項睇計法。", ja: "各行をタップすると計算方法を表示します。" },
  compare: { en: "Compare plans", "zh-Hant": "方案對比", ja: "プラン比較" },
  planSave: { en: "Budget", "zh-Hant": "慳錢版", ja: "節約" },
  planCurrent: { en: "Current", "zh-Hant": "而家", ja: "現在" },
  planPremium: { en: "Premium", "zh-Hant": "品質版", ja: "上質" },
  apply: { en: "Use this", "zh-Hant": "用呢個", ja: "これにする" },
  swapsN: { en: "items swapped, same layout & style", "zh-Hant": "件換款，位置同風格不變", ja: "点を入れ替え（配置・スタイルはそのまま）" },
  access: { en: "Delivery access", "zh-Hant": "送貨入屋", ja: "搬入経路" },
  doorW: { en: "Front door width", "zh-Hant": "大門闊度", ja: "玄関ドア幅" },
  liftDoorW: { en: "Lift door width", "zh-Hant": "𨋢門闊度", ja: "エレベーター扉幅" },
  liftDepth: { en: "Lift car depth", "zh-Hant": "𨋢深度", ja: "エレベーター奥行" },
  accessNote: {
    en: "Sofas and armchairs ship assembled; beds, wardrobes, desks and tables ship flat-packed.",
    "zh-Hant": "梳化、扶手椅原件送；床、衣櫃、書枱、餐枱拆裝送。",
    ja: "ソファ・アームチェアは完成品、ベッド・収納・机は分解梱包で配送。",
  },
  duty: { en: "Import duty", "zh-Hant": "進口關稅", ja: "輸入関税" },
  tax: { en: "Sales tax", "zh-Hant": "銷售稅", ja: "消費税等" },
  total: { en: "Total", "zh-Hant": "合計", ja: "合計" },
  lead: { en: "Production + shipping", "zh-Hant": "生產 + 運輸", ja: "製造＋輸送" },
  days: { en: "days", "zh-Hant": "日", ja: "日" },
  sample: {
    en: "Sample catalog, rates, freight and duty — for demonstration only.",
    "zh-Hant": "目錄、匯率、運費同關稅均為示意數據，只作演示。",
    ja: "カタログ・為替・運賃・関税はデモ用のサンプルです。",
  },
  compliance: { en: "Electrical compliance", "zh-Hant": "電器合規", ja: "電気製品の適合性" },
  zhihu: { en: "Real experience from Zhihu", "zh-Hant": "知乎過來人經驗", ja: "知乎の実体験" },
  verified: { en: "verbatim, checked", "zh-Hant": "原文已核對", ja: "原文照合済み" },
  items: { en: "Items", "zh-Hant": "已選家具", ja: "選んだ家具" },
  empty: {
    en: "No furniture yet — tell Kanshan your style and budget.",
    "zh-Hant": "未有家具，同看山師傅講你嘅風格同預算。",
    ja: "まだ家具がありません。スタイルと予算を伝えてください。",
  },
  newDesign: { en: "New conversation", "zh-Hant": "新對話", ja: "新しい会話" },
  quoteTool: { en: "Check a contractor quote", "zh-Hant": "審裝修報價單", ja: "見積書チェック" },
  noKey: {
    en: "LLM not configured: set LLM_BASE_URL / LLM_API_KEY / LLM_MODEL in .env.local",
    "zh-Hant": "未設定對話模型：請喺 .env.local 設定 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL",
    ja: "LLM 未設定：.env.local に LLM_BASE_URL / LLM_API_KEY / LLM_MODEL を設定してください",
  },
} satisfies Record<string, Record<Lang, string>>;

/** 开场示例：按当前市场的货币和地名生成，预算约合人民币 3.3 万 */
export function starters(lang: Lang, m: { name: Record<Lang, string>; currency: string; perCny: number }, imported = false): string[] {
  const amt = (cny: number) => {
    const v = cny * m.perCny;
    const r = v >= 100000 ? 10000 : v >= 10000 ? 1000 : 500;
    return `${m.currency} ${(Math.round(v / r) * r).toLocaleString("en")}`;
  };
  const place = m.name[lang];
  if (imported) {
    return ({
      en: [`Furnish my home in a Japandi style with light oak flooring and warm white walls, around ${amt(33000)}.`, "Try linen wallpaper and walnut flooring with warm lighting."],
      "zh-Hant": [`我想要日系原木風，淺橡木地板同暖白牆，傢俬預算大約 ${amt(33000)}。`, "想試亞麻牆紙、胡桃木地板，同埋暖色燈光。"],
      ja: [`明るいオークの床と暖かみのある白い壁で、ジャパンディ風に。家具の予算は ${amt(33000)} です。`, "リネン調の壁紙とウォールナット床、暖色照明にしてください。"],
    } satisfies Record<Lang, string[]>)[lang];
  }
  if (lang === "zh-Hant")
    return [
      `我哋兩公婆喺${place}啱啱收樓，想要日系原木風，客廳同主人房預算大約 ${amt(33000)}。`,
      `我喺屋企工作，睡房二要放張書枱同櫈，現代風格，${amt(8000)} 以內。`,
      "客廳想睇落大啲、暖啲。",
    ];
  if (lang === "ja")
    return [
      `${place}で2人暮らしを始めます。ジャパンディスタイルで、リビングと主寝室を ${amt(33000)} くらいで揃えたいです。`,
      `在宅勤務なので、寝室2にデスクと椅子を置きたいです。モダンスタイルで ${amt(8000)} 以内。`,
      "リビングをもっと広く、温かい雰囲気にしてください。",
    ];
  return [
    `We're a couple who just got the keys to our place in ${place}. Japandi style, about ${amt(33000)} for the living room and master bedroom.`,
    `I work from home — I need a desk and chair in Bedroom 2. Modern style, under ${amt(8000)}.`,
    "Make the living room feel bigger and warmer.",
  ];
}

export const TOOL_LABEL: Record<string, Record<Lang, string>> = {
  show_result: { en: "Open result", "zh-Hant": "打開結果", ja: "結果を開く" },
  draft_utilities: { en: "Draft service routes", "zh-Hant": "出水電走線", ja: "給排水・電気を検討" },
  use_sample_floorplan: { en: "Use sample floor plan", "zh-Hant": "套用示意戶型", ja: "サンプル間取りを使用" },
  set_finishes: { en: "Apply finishes", "zh-Hant": "套用牆地物料", ja: "仕上げを適用" },
  get_floorplan: { en: "Read floor plan", "zh-Hant": "讀戶型", ja: "間取りを確認" },
  search_catalog: { en: "Search factory catalog", "zh-Hant": "搵工廠目錄", ja: "工場カタログ検索" },
  place_item: { en: "Place", "zh-Hant": "擺放", ja: "配置" },
  compare_plans: { en: "Compare plans", "zh-Hant": "方案對比", ja: "プラン比較" },
  move_item: { en: "Move", "zh-Hant": "移動", ja: "移動" },
  replace_item: { en: "Swap", "zh-Hant": "替換", ja: "入れ替え" },
  remove_item: { en: "Remove", "zh-Hant": "移走", ja: "削除" },
  set_market: { en: "Destination", "zh-Hant": "目的地", ja: "配送先" },
  get_budget: { en: "Landed cost", "zh-Hant": "計到岸價", ja: "到着コスト計算" },
  zhihu_experience: { en: "Zhihu experience", "zh-Hant": "知乎經驗", ja: "知乎の体験談" },
};
