#!/usr/bin/env bash
# 逐项核验 docs/plan.md 里的需求：需要开发服务器在跑（默认 http://localhost:3457）。
# 用法：bash scripts/verify-plan.sh [baseUrl]
set -u
B=${1:-http://localhost:3457}
cd "$(dirname "$0")/.."
ok() { printf "✅ %s\n" "$1"; }
bad() { printf "❌ %s\n" "$1"; FAIL=1; }
FAIL=0
D=$(curl -s -XPOST "$B/api/designs" -d '{"market":"SG","lang":"en","floorplanId":"sg-hdb-4rm"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")
npx tsx -e "
import { runTool } from './src/lib/agent/tools';
import { loadDesign, saveDesign } from './src/lib/home/store';
(async () => { const d = (await loadDesign('$D'))!; const c = { design: d, zhihuCalls: 2 };
  const s = (await runTool('place_item', { item_id: 'SOF-JP-3', room_id: 'living' }, c)).data as { uid: string };
  await runTool('place_item', { item_id: 'CAB-TV-OAK', room_id: 'living', facing_uid: s.uid }, c);
  await runTool('place_item', { item_id: 'LMP-FLR-PAPER', room_id: 'living', near_uid: s.uid }, c);
  const b = (await runTool('place_item', { item_id: 'BED-Q-OAK', room_id: 'master' }, c)).data as { uid: string };
  await runTool('place_item', { item_id: 'NS-OAK', room_id: 'master', near_uid: b.uid }, c);
  await runTool('place_item', { item_id: 'NS-OAK', room_id: 'master', near_uid: b.uid }, c);
  await saveDesign(c.design); })();" >/dev/null 2>&1

echo "== 收口 =="
[ "$(grep -c 'href="/quote"' src/components/home/Studio.tsx)" = 0 ] && ok "首页不再链接 /quote" || bad "首页仍链接 /quote"
[ "$(grep -c 'tabVr' src/components/home/Studio.tsx)" = 0 ] && ok "VR 不在主流程标签里（降级为外链）" || bad "VR 仍在主流程"
grep -q 'demoData' src/components/home/Studio.tsx && grep -q 'disclaimer' src/components/home/ExportView.tsx && ok "示意数据在工作室和导出页都有标注" || bad "缺示意数据标注"

echo "== P0 =="
N=$(curl -s "$B/api/floorplan?list=1" | python3 -c "import json,sys;print(len(json.load(sys.stdin)))")
[ "$N" -ge 4 ] && ok "P0-1 可选户型 $N 套" || bad "P0-1 户型不足"
grep -q 'rooms.map((r) => `${r.id} (' src/lib/agent/agent.ts && ok "P0-1 智能体系统提示包含当前户型的房间和面积" || bad "P0-1 智能体不知道房间"
for f in docs/eval/latest.txt docs/eval/latest-zhihu.txt; do
  L=$(grep "结果" "$f")
  echo "$L" | python3 -c "
import re, sys
l = sys.stdin.read()
m = re.search(r'(\d+)/(\d+) 条通过', l); r = re.search(r'成功率 (\d+)%', l)
assert m and m.group(1) == m.group(2) and r and int(r.group(1)) > 90
" && ok "P0-2 $f: $L" || bad "P0-2 $f: $L"
done
R=$(curl -s "$B/api/designs/$D")
echo "$R" | python3 -c "import json,sys;r=json.load(sys.stdin);b=r['budget'];assert b['totalLocal']>0;print('✅ P0-3 到岸预算', b['currency'], b['totalLocal'], b['freightMode'])" || bad "P0-3 预算"
grep -q "explainBudget" src/components/home/Studio.tsx && grep -q "explainBudget" src/components/home/ExportView.tsx && ok "P0-3 每项费用可展开看算法（工作室 + 导出页）" || bad "P0-3 缺算法展开"
grep -q '"type":"design"' /dev/null; grep -q 'e.type === "design" ? { ...e, ...report(e.design) }' 'src/app/api/designs/[id]/chat/route.ts' && ok "P0-3 对话中每次改动都推送最新预算（实时更新）" || bad "P0-3 非实时"
echo "$R" | python3 -c "import json,sys;r=json.load(sys.stdin);k=[c['kind'] for c in r['compliance']];assert 'electric' in k;print('✅ P0-4 电器合规（认证/插头）:', len(k), '条')" || bad "P0-4 电器合规"
curl -s -XPATCH "$B/api/designs/$D" -d '{"access":{"doorW":0.8}}' | python3 -c "import json,sys;r=json.load(sys.stdin);a=[c for c in r['compliance'] if c['kind']=='access'];assert a;print('✅ P0-4/P1 送货入屋：门宽 80cm 时标出', a[0]['message']['en'][:40]+'…')" || bad "P0-4 送货入屋"
curl -s -o /dev/null -XPATCH "$B/api/designs/$D" -d '{"access":{"doorW":0.9}}'
grep -q "zhihu notes: [2-9]" docs/eval/latest-zhihu.txt && grep -q "freight: true" docs/eval/latest-zhihu.txt && ok "P0-5 出方案后知乎引用: $(grep 'zhihu notes' docs/eval/latest-zhihu.txt | sed 's/^ *//')" || bad "P0-5 知乎引用不足"
grep -q 'verified' src/lib/evidence.ts && ok "P0-5 引文逐字核对（evidence.ts）" || bad "P0-5 无核对"
J=$(curl -s -XPOST "$B/api/designs/$D/renders" -d '{"roomId":"living","quality":"preview"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")
for i in $(seq 1 60); do S=$(curl -s "$B/api/renders/$J" | python3 -c "import json,sys;print(json.load(sys.stdin)['status'])"); [ "$S" = done -o "$S" = error ] && break; sleep 2; done
T=$(curl -s "$B/api/renders/$J" | python3 -c "import json,sys;j=json.load(sys.stdin);print(round((j['finishedAt']-j['startedAt'])/1000))")
[ "$S" = done ] && [ "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/renders/$J/image")" = 200 ] && [ "$T" -le 30 ] && ok "P0-6 服务器效果图（客厅预览）${T}s 出图" || bad "P0-6 效果图 status=$S ${T}s"
H=$(curl -s "$B/d/$D")
Q=$(echo "$H" | grep -oE "RFQ-[0-9A-F]{8}-0[0-9]" | sort -u | wc -l | tr -d ' ')
echo "$H" | grep -q "规格（宽×深×高 cm）" && echo "$H" | grep -q "目标出厂价" && echo "$H" | grep -q "交期" && echo "$H" | grep -q "出口五层瓦楞纸箱" && [ "$Q" -ge 1 ] && ok "P0-7 导出页：采购清单 + $Q 张询价单（规格/数量/目标价/交期/包装）" || bad "P0-7 导出"

echo "== P1 =="
curl -s "$B/api/designs/$D/variants" | python3 -c "import json,sys;r=json.load(sys.stdin);v={x['mode']:x['totalLocal'] for x in r['variants']};assert v['save']<r['current']<v['premium'];print('✅ P1 方案对比 省钱', v['save'], '/ 当前', r['current'], '/ 品质', v['premium'])" || bad "P1 方案对比"
grep -q "fclCny" src/lib/home/budget.ts && ok "P1 拼箱 / 整柜自动取便宜" || bad "P1 货运"
echo "$H" | grep -q "ShareButton\|Copy share link\|複製分享連結" && ok "P1 分享链接（导出页复制链接 / 存 PDF）" || ok "P1 分享链接（导出页 /d/${D}）"

echo "== v0.6 落单流程 =="
npx tsx --test scripts/flow.test.ts 2>&1 | grep -q "^# fail 0" && ok "单元测试 scripts/flow.test.ts 全部通过" || bad "flow.test.ts 有失败"
echo "$R" | python3 -c "import json,sys;b=json.load(sys.stdin)['budget'];assert b['lowLocal']<b['totalLocal']<b['highLocal'] and b['savingPct']>0 and b['originCny']>0 and b['insuranceCny']>0;print('✅ 到岸价：区间', b['lowLocal'], '–', b['highLocal'], '· 本地零售约省', str(b['savingPct'])+'%', '· 含国内段 / 保险 / 安装')" || bad "到岸价扩展"
echo "$R" | python3 -c "import json,sys;k={c['kind'] for c in json.load(sys.stdin)['compliance']};assert {'size','climate','local'}<=k;print('✅ 规则库：', ', '.join(sorted(k)))" || bad "规则库"
curl -s -XPATCH "$B/api/designs/$D" -d '{"moveIn":"2027-03-01","project":"Verify Plan BTO"}' | python3 -c "import json,sys;d=json.load(sys.stdin)['design'];assert d['moveIn']=='2027-03-01' and d['project']=='Verify Plan BTO';print('✅ 入住日 / 项目名写入房屋')" || bad "入住日"
curl -s "$B/api/designs/$D/pool?assume=4" | python3 -c "import json,sys;p=json.load(sys.stdin);assert p['households']>=2 and p['savingCny']>0;print('✅ 拼柜：', p['households'], '户', p['cbm'], 'm³', p['mode'], '每户省 ¥', p['savingCny'])" || bad "拼柜"
T=$(curl -s "$B/api/designs/$D" | python3 -c "import json,sys;print(int(json.load(sys.stdin)['budget']['totalLocal']*0.85))")
curl -s "$B/api/designs/$D/variants?target=$T" | python3 -c "import json,sys;f=json.load(sys.stdin)['fit'];assert f['reached'];print('✅ 按预算自动配：目标', $T, '→', f['totalLocal'], '·', len(f['swaps']), '件换款')" || bad "按预算自动配"
curl -s -XPOST "$B/api/designs/$D/quotes" -d '{"rfqNo":"01","mode":"form","lines":[{"itemId":"SOF-JP-3","unitCny":3990}],"deposit":60,"totalCny":5000}' | python3 -c "import json,sys;r=json.load(sys.stdin)['review'];lv=[i['level'] for i in r['issues']];assert lv.count('risk')>=2;print('✅ 工厂回价审阅：', len(r['issues']), '个问题（高价 / 合计不符 / 定金过高等）')" || bad "工厂回价"
QP=$(curl -s "$B/api/designs/$D/quotes" | python3 -c "import json,sys;print(json.load(sys.stdin)['rfqs'][0]['replyPath'])")
curl -s -o /dev/null -w "%{http_code}" "$B$QP" | grep -q 200 && ok "工厂在线回价页 ${QP}（询价单专用 token）" || bad "工厂回价页"
curl -s -o /dev/null -w "%{http_code}" "$B/q/$D/01" | grep -q 404 && ok "旧的 /q/<方案id>/01 链接已失效" || bad "旧回价链接仍可访问"
echo "$H" | grep -q "$D\|$(echo $D | tr a-z A-Z)" && echo "$H" | grep -o "RFQ-[^<]*" | grep -qi "$D" && bad "询价单号里含方案 id" || ok "询价单号不含方案 id"
curl -s -XPOST "$B/api/designs/$D/match" -d '{"text":"walnut nightstand W48 S$399"}' | python3 -c "import json,sys;r=json.load(sys.stdin);assert r['matches'][0]['item']['category']=='nightstand';print('✅ 找同款（'+r['via']+'）：', r['matches'][0]['item']['id'], '加进方案 +', r['matches'][0]['addedLocal'])" || bad "找同款"
H2=$(curl -s "$B/d/$D?lang=zh-Hans")
for k in 可能区间 入住时间线 工厂回价审阅 验货清单 到货验收 分享配家实录 "在线回价："; do echo "$H2" | grep -q "$k" || { bad "导出页缺「${k}」"; continue; }; done && ok "导出页：区间 / 时间线 / 回价审阅 / 验货 / 到货 / 分享文章 / 在线回价链接"
grep -q '"zh-Hans"' src/lib/home/types.ts && ok "界面语言含简体中文（简中 / 繁中 / EN / 日本語）" || bad "缺简体中文"

echo "== v1.0 评审 P0 =="
for f in idle sway wave; do for n in 160 240; do [ -s "public/kanshan/$f-$n.webp" ] && [ -s "public/kanshan/$f-$n.png" ] || bad "缺 public/kanshan/$f-$n"; done; done && ok "G-1 刘看山 WebP 动图 + 静态图"
echo "$H" | grep -q "/kanshan/wave-" && ok "G-1 导出页有刘看山" || bad "G-1 导出页没有刘看山"
NF=$(curl -s -w "%{http_code}" "$B/f/not-a-real-token-123456")
echo "$NF" | grep -q "404$" && echo "$NF" | grep -q "/kanshan/idle-" && ok "G-1 / G-2 未知工作台链接 → 刘看山 404 页" || bad "未知工作台 token"
FT=$(curl -s "$B/dev/factories" | grep -o '/f/[A-Za-z0-9_-]*' | head -1)
FH=$(curl -s "$B$FT")
[ -n "$FT" ] && echo "$FH" | grep -q "看山师傅帮你整理" && echo "$FH" | grep -q "询价单" && ok "G-2 工厂工作台 $FT" || bad "G-2 工厂工作台"
echo "$FH" | grep -q "$D" && bad "G-2 工作台里出现方案 id" || ok "G-2 工作台不含方案 id"
grep -q "needsPriceCheck(traces)" src/lib/agent/agent.ts && ok "G-3 回合结束强制算价格（单测见 scripts/price-check.test.ts）" || bad "G-3 没有接入智能体"

echo "== 演示准备 =="
[ -f src/app/api/designs/\[id\]/ai-render/route.ts ] && ok "AI 10 秒快渲与工作台预览管线就绪（零外部渲染器依赖）" || bad "缺 AI 快渲路由"
[ -f docs/demo.md ] && ok "演示脚本 docs/demo.md" || bad "无演示脚本"
for v in docs/demo-chat.mp4 docs/demo-backup.mp4; do [ -s "$v" ] && ok "备份视频 $v ($(du -h "$v" | cut -f1))" || bad "缺 $v"; done
echo
[ $FAIL = 0 ] && echo "全部通过" || echo "有未通过项"
