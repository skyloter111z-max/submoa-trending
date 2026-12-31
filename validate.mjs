// 순위 파일(trending.json)을 올리기 전에 검사한다. 통과하지 못하면 올리지 않는다.
//   node validate.mjs            → trending.json 검사
//   node validate.mjs 다른파일.json
// 앱(구독모아)의 lib/trending.ts parseTrending과 같은 규칙이다. 앱은 어긋난 파일을 통째로 버리고 앱에 든 순위를 쓰므로,
// 여기서 걸러야 "갱신했는데 앱에는 안 보이는" 일이 없다. 규칙을 바꾸면 두 곳을 같이 바꾼다.
import fs from "node:fs";

const file = process.argv[2] ?? "trending.json";
const SERVICE_IDS = ["netflix", "disneyplus", "tving", "wavve", "coupangplay", "youtubepremium"]; // 구독모아 lib/merchants.ts의 OTT id와 같아야 한다
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const errors = [];
const warns = [];
const str = (v, max) => typeof v === "string" && v.trim().length > 0 && v.trim().length <= max;

let doc;
try { doc = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { console.error(`읽을 수 없음: ${e.message}`); process.exit(1); }

if (doc.version !== 1) errors.push("version은 1이어야 한다");
if (!str(doc.source, 80)) errors.push("source(출처)가 없거나 80자를 넘는다");
const { from, to } = doc.period ?? {};
for (const [k, v] of [["period.from", from], ["period.to", to], ["announcedOn", doc.announcedOn]]) {
  if (!str(v, 10) || !ISO.test(v) || Number.isNaN(Date.parse(v))) errors.push(`${k}는 YYYY-MM-DD 날짜여야 한다`);
}
if (errors.length === 0) {
  if (from > to) errors.push("period.from이 period.to보다 뒤다");
  if (doc.announcedOn < to) errors.push("announcedOn(발표일)이 집계 기간보다 앞이다");
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (days !== 6) warns.push(`집계 기간이 7일이 아니다(${days + 1}일)`);
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  if (doc.announcedOn > today) errors.push(`announcedOn(${doc.announcedOn})이 오늘(${today})보다 뒤다`);
}
if (!Array.isArray(doc.items) || doc.items.length < 5 || doc.items.length > 20) {
  errors.push("items는 5~20편이어야 한다");
} else {
  if (doc.items.length !== 10) warns.push(`10편이 아니다(${doc.items.length}편)`);
  const titles = new Set();
  doc.items.forEach((it, i) => {
    const at = `${i + 1}위`;
    if (it?.rank !== i + 1) errors.push(`${at}: rank가 ${i + 1}이 아니다`);
    if (!str(it?.title, 60)) errors.push(`${at}: title이 없거나 60자를 넘는다`);
    if (!str(it?.where, 30)) errors.push(`${at}: where(방송사·서비스)가 없거나 30자를 넘는다`);
    if (titles.has(it?.title)) errors.push(`${at}: 제목이 겹친다(${it.title})`);
    titles.add(it?.title);
    if (it?.kind !== undefined && !str(it.kind, 20)) errors.push(`${at}: kind가 20자를 넘는다`);
    if (it?.serviceId !== undefined && !SERVICE_IDS.includes(it.serviceId)) errors.push(`${at}: 모르는 serviceId "${it.serviceId}"`);
    if (it?.note !== undefined && !str(it.note, 80)) errors.push(`${at}: note가 80자를 넘는다`);
    if (it?.genre !== undefined && !str(it.genre, 20)) errors.push(`${at}: genre가 20자를 넘는다`);
    if (it?.synopsis !== undefined && !str(it.synopsis, 200)) errors.push(`${at}: synopsis가 200자를 넘는다`);
    if (it?.image !== undefined) errors.push(`${at}: image를 넣지 않는다 — 이미지는 쓰지 않기로 했다(앱도 읽지 않는다)`);
    if (it?.cast !== undefined) {
      if (!Array.isArray(it.cast) || it.cast.length > 6) errors.push(`${at}: cast는 6명까지`);
      else it.cast.forEach((c) => {
        if (!str(c?.name, 20)) errors.push(`${at}: 출연진 이름이 없거나 20자를 넘는다`);
        if (c?.role !== undefined && !str(c.role, 30)) errors.push(`${at}: 배역이 30자를 넘는다(${c?.name})`);
        if (c?.image !== undefined) errors.push(`${at}: 출연진 image를 넣지 않는다(${c?.name})`);
      });
    }
    if (it?.metric !== undefined) {
      const m = it.metric;
      if (typeof m !== "object" || m === null) errors.push(`${at}: metric은 { label, value, basis } 모양이어야 한다`);
      else {
        if (!str(m.label, 12)) errors.push(`${at}: metric.label(무엇을 잰 숫자인지)이 없거나 12자를 넘는다`);
        if (!str(m.value, 12) || !/\d/.test(m.value)) errors.push(`${at}: metric.value가 없거나 12자를 넘거나 숫자가 없다`);
        if (!str(m.basis, 50)) errors.push(`${at}: metric.basis(근거: 조사 기관·회차·날짜)가 없거나 50자를 넘는다 — 근거 없는 숫자는 넣지 않는다`);
      }
    }
    if (it?.trailer !== undefined) {
      const t = it.trailer;
      if (typeof t !== "object" || t === null || !/^[A-Za-z0-9_-]{11}$/.test(t.id ?? "")) errors.push(`${at}: trailer.id는 유튜브 영상 id 11자여야 한다(주소를 넣지 않는다)`);
      else if (!str(t.channel, 30)) errors.push(`${at}: trailer.channel(올린 공식 채널 이름)이 없거나 30자를 넘는다`);
    } else warns.push(`${at}: 예고편이 없다`);
    if (!it?.synopsis) warns.push(`${at}: 줄거리가 없다`);
    if (!it?.cast?.length) warns.push(`${at}: 출연진이 없다`);
  });
}
const text = JSON.stringify(doc);
for (const word of ["실시간", "AI 추천", "매일 갱신"]) if (text.includes(word)) errors.push(`쓰면 안 되는 말이 들어 있다: "${word}"`);
if (doc.imageCredit !== undefined) errors.push("imageCredit을 넣지 않는다 — 이미지는 쓰지 않는다");

for (const w of warns) console.log(`주의: ${w}`);
if (errors.length > 0) { for (const e of errors) console.error(`오류: ${e}`); process.exit(1); }
console.log(`통과: ${doc.source} · ${from}~${to} · ${doc.items.length}편`);
