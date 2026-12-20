// 결합 혜택 목록(bundles.json)을 올리기 전에 검사한다. 통과하지 못하면 올리지 않는다.
//   node validate-bundles.mjs            → bundles.json 검사
//   node validate-bundles.mjs 다른파일.json
// 앱(구독모아)의 lib/bundles.ts parseBundles와 같은 규칙이다. 앱은 어긋난 파일을 통째로 버리고 앱에 든 목록을 쓰므로,
// 여기서 걸러야 "갱신했는데 앱에는 안 보이는" 일이 없다. 규칙을 바꾸면 두 곳을 같이 바꾼다.
import fs from "node:fs";

const file = process.argv[2] ?? "bundles.json";
// 구독모아 lib/merchants.ts의 서비스 id. 여기 없는 id는 앱이 버린다(로고와 "쓰는 구독 포함"이 안 나올 뿐 묶음은 보인다)
const SERVICE_IDS = [
  "netflix", "disneyplus", "tving", "wavve", "coupangplay", "appletv", "watcha", "laftel", "primevideo", "spotvnow",
  "youtubepremium", "chzzk", "soop", "chatgpt", "claude", "gemini", "perplexity", "cursor", "midjourney",
  "spotify", "melon", "coupangwow", "baemin", "naverplus", "icloud", "ms365",
];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (v) => typeof v === "string" && ISO.test(v) && !Number.isNaN(Date.parse(v));
const str = (v, max) => typeof v === "string" && v.trim().length > 0 && v.trim().length <= max;
const errors = [];
const warns = [];

let doc;
try { doc = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { console.error(`읽을 수 없음: ${e.message}`); process.exit(1); }

const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
if (doc.version !== 1) errors.push("version은 1이어야 한다");
if (!isDate(doc.updatedOn)) errors.push("updatedOn(목록을 손본 날)은 YYYY-MM-DD 날짜여야 한다");
else if (doc.updatedOn > today) errors.push(`updatedOn(${doc.updatedOn})이 오늘(${today})보다 뒤다`);
// 겜스고 카드 스위치. 운영자만 손으로 바꾼다(ROUTINE-BUNDLES.md). 있으면 true/false여야 한다 — 앱은 정확히 true일 때만 켠다
if ("sharingLink" in doc && typeof doc.sharingLink !== "boolean") errors.push("sharingLink는 true 또는 false여야 한다");

if (!Array.isArray(doc.items) || doc.items.length < 1 || doc.items.length > 40) {
  errors.push("items는 1~40개여야 한다");
} else {
  const ids = new Set();
  doc.items.forEach((it, i) => {
    const at = `${i + 1}번째(${it?.id ?? "id 없음"})`;
    if (!str(it?.id, 40) || !/^[a-z0-9-]+$/.test(it.id)) errors.push(`${at}: id는 영문 소문자·숫자·-로 40자까지`);
    if (ids.has(it?.id)) errors.push(`${at}: id가 겹친다`);
    ids.add(it?.id);
    if (!str(it?.seller, 30)) errors.push(`${at}: seller(돈을 내는 곳)가 없거나 30자를 넘는다`);
    if (!str(it?.source, 40)) errors.push(`${at}: source(어디서 확인했는지)가 없거나 40자를 넘는다 — 출처 없는 묶음은 넣지 않는다`);
    else if (/보도|기사|언론/.test(it.source)) errors.push(`${at}: source가 기사다 — 파는 곳의 공식 화면(앱·누리집·고객센터·공지)에서 확인한 것만 싣는다`);
    if (!isDate(it?.checkedOn)) errors.push(`${at}: checkedOn(확인한 날)은 YYYY-MM-DD 날짜여야 한다`);
    else if (isDate(doc.updatedOn) && it.checkedOn > doc.updatedOn) errors.push(`${at}: checkedOn이 updatedOn보다 뒤다`);

    if (!Array.isArray(it?.parts) || it.parts.length < 2 || it.parts.length > 4) errors.push(`${at}: parts(묶인 구독)는 2~4개`);
    else it.parts.forEach((p) => {
      if (!str(p?.name, 24)) errors.push(`${at}: 구독 이름이 없거나 24자를 넘는다`);
      if (p?.serviceId !== undefined && !SERVICE_IDS.includes(p.serviceId)) warns.push(`${at}: 모르는 serviceId "${p.serviceId}" — 앱이 버린다`);
    });

    // 기간은 반드시 있어야 한다: 끝나는 날이 있는 행사(promo)이거나, 끝나는 날이 정해지지 않은 상시 상품(ongoing)
    const t = it?.term;
    if (t?.kind === "promo") {
      if (!isDate(t.to)) errors.push(`${at}: 행사(promo)는 term.to(끝나는 날, YYYY-MM-DD)가 있어야 한다`);
      else {
        if (t.to < today) errors.push(`${at}: 이미 끝난 행사다(${t.to}) — 목록에서 뺀다`);
        if (isDate(it?.checkedOn) && t.to < it.checkedOn) errors.push(`${at}: 확인한 날에 이미 끝난 행사다`);
      }
      if (t.from !== undefined && (!isDate(t.from) || (isDate(t.to) && t.from > t.to))) errors.push(`${at}: term.from이 날짜가 아니거나 term.to보다 뒤다`);
    } else if (t?.kind === "ongoing") {
      if (t.to !== undefined || t.from !== undefined) errors.push(`${at}: 상시(ongoing)에는 from/to를 넣지 않는다 — 끝나는 날이 있으면 promo다`);
      if (isDate(it?.checkedOn)) {
        const age = Math.round((Date.parse(today) - Date.parse(it.checkedOn)) / 86400000);
        if (age > 45) errors.push(`${at}: 상시 상품인데 확인한 지 ${age}일 됐다 — 다시 확인해 checkedOn을 바꾸거나 뺀다`);
      }
    } else {
      errors.push(`${at}: term(기간)이 없다 — { "kind": "promo", "to": "YYYY-MM-DD" } 또는 { "kind": "ongoing" }`);
    }

    if (it?.monthly !== undefined && !(Number.isInteger(it.monthly) && it.monthly > 0 && it.monthly <= 300000)) {
      errors.push(`${at}: monthly(한 달 요금, 원)는 1~300000 사이 정수 — 확인하지 못했으면 칸을 뺀다`);
    }
    if (it?.priceNote !== undefined && !str(it.priceNote, 20)) errors.push(`${at}: priceNote가 20자를 넘는다`);
    if (it?.priceNote !== undefined && it?.monthly === undefined) errors.push(`${at}: monthly 없이 priceNote만 있다`);
    if (it?.note !== undefined && !str(it.note, 60)) errors.push(`${at}: note가 60자를 넘는다`);
    if (it?.family !== undefined && !str(it.family, 60)) errors.push(`${at}: family(함께 쓸 때 달라지는 것)가 60자를 넘는다`);
    if (it?.monthly === undefined) warns.push(`${at}: 요금이 없다`);
    if (it?.image !== undefined || it?.url !== undefined) errors.push(`${at}: image·url 칸을 넣지 않는다(앱이 읽지 않는다)`);
  });
}
const text = JSON.stringify(doc);
for (const word of ["실시간", "AI 추천", "매일 갱신", "최저가", "가장 싼"]) if (text.includes(word)) errors.push(`쓰면 안 되는 말이 들어 있다: "${word}"`);

for (const w of warns) console.log(`주의: ${w}`);
if (errors.length > 0) { for (const e of errors) console.error(`오류: ${e}`); process.exit(1); }
const promos = doc.items.filter((it) => it.term.kind === "promo").length;
console.log(`통과: ${doc.updatedOn} · 묶음 ${doc.items.length}개 (행사 ${promos}, 상시 ${doc.items.length - promos})`);
