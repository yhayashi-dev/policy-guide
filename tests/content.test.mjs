import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate } from '../scripts/validate.mjs';
import { matches } from '../lib/search.ts';
const a = JSON.parse(readFileSync('content/articles.json'));
const s = JSON.parse(readFileSync('content/sources.json'));
const historical = JSON.parse(readFileSync('tests/fixtures/articles-2026-09-12.json'));
const activeSlugs = ['political-donations', 'disability-lifelong-support', 'vehicle-tax-surcharge', 'vehicle-theft', 'special-city', 'small-business-support', 'housing-speculation-tax'];
test('published data is valid', () => assert.deepEqual(validate(a, s), []));
for (const [name, mutate] of [
  ['missing source', (x) => (x[0].summaryRefs = ['missing'])],
  ['future event marked complete', (x) => (x[0].events[0].date = '2099-01-01')],
  ['missing confirmation date', (x) => (x[0].checkedAt = '')],
  ['invalid calendar date', (x) => (x[0].updatedAt = '2026-02-30')],
  ['duplicate slug', (x) => (x[1].slug = x[0].slug)],
  ['invalid status', (x) => (x[0].status = 'guess')],
  [
    'inconsistent implementation',
    (x) => {
      x[0].status = '施行済み';
      x[0].pending = true;
    },
  ],
  ['missing dissent section', (x) => (x[0].cons = [])],
])
  test(`rejects ${String(name)}`, () => {
    const x = structuredClone(a);
    mutate(x);
    assert.ok(validate(x, s).length > 0);
  });
test('current deliberating topics retain exact original bill identities', () => {
  const active = a.filter(x => activeSlugs.includes(x.slug));
  assert.equal(a.filter(x => matches(x, '', 'すべて', '審議中')).length, activeSlugs.length + 15);
  assert.deepEqual(active.map(x => x.slug).sort(), [...activeSlugs].sort());
  for (const topic of active) {
    assert.equal(topic.status, '衆議院審議');
    assert.equal(topic.lawId, historical.find(x => x.slug === topic.slug).lawId);
    assert.equal(topic.enacted, false);
    assert.equal(topic.pending, false);
    assert.ok(topic.current.text.includes('第222回国会'));
    assert.ok(topic.current.text.includes('第221回国会'));
    assert.ok(topic.current.refs.includes('diet-221'));
  }
});
test('pending includes exact future and partial implementations', () =>
  assert.deepEqual(
    a.filter((x) => matches(x, '', 'すべて', '施行待ち')).map(x => x.slug).sort(),
    ['police-remote-analysis','pollution-survivor-compensation','local-public-survivor-compensation','elderly-medical-financial-income','child-safety-dbs','disaster-agency','guardianship-wills','high-cost-medical','income-tax-2026','junior-high-classes','pension-reform','personal-data-reform','public-data-use','social-insurance','solar-panel-recycling','workers-compensation'].sort(),
  ));
test('Japanese keyword and category combine', () =>
  assert.deepEqual(
    a.filter((x) => matches(x, '医療費', '医療', 'すべて')).map((x) => x.slug),
    ['high-cost-medical'],
  ));
test('width normalization works', () =>
  assert.equal(
    matches(
      a.find((x) => x.slug === 'social-insurance'),
      '１０６',
      'すべて',
      'すべて',
    ),
    true,
  ));
test('multiple keywords use AND', () =>
  assert.equal(
    a.filter((x) => matches(x, '医療費 架空語', 'すべて', 'すべて')).length,
    0,
  ));
test('source content is not executable markup', () =>
  assert.ok(!JSON.stringify(a).includes('<script')));

test('at least thirty topics and all original slugs preserved', () => {
  assert.ok(a.length >= 30);
  for (const slug of ['pension-reform','social-insurance','high-cost-medical','working-pension','childcare-pension']) assert.ok(a.some(x => x.slug === slug));
});
test('recess review stays distinct from active deliberation and enacted laws', () => {
  const recess = historical.filter(x => matches(x, '', 'すべて', '継続審査'));
  assert.equal(historical.length, 30);
  assert.deepEqual(validate(historical, s), []);
  assert.equal(historical.filter(x => matches(x, '', 'すべて', '審議中')).length, 0);
  assert.equal(recess.length, 8);
  for (const topic of recess) {
    assert.equal(matches(topic, '', 'すべて', '審議中'), false);
    assert.equal(matches(topic, '', 'すべて', '審議中・継続審査'), true);
    assert.equal(matches(topic, '', 'すべて', '成立済み'), false);
    assert.equal(matches(topic, '', 'すべて', '施行待ち'), false);
  }
});
test('new topics combine keyword, category and status', () => {
  assert.deepEqual(a.filter(x => matches(x, '住宅', '税金', '衆議院審議')).map(x => x.slug), ['housing-speculation-tax']);
  assert.deepEqual(a.filter(x => matches(x, 'パスポート', '行政', '施行済み')).map(x => x.slug), ['passport-reform']);
});
test('all requested fields have published coverage', () => {
  const categories = new Set(a.flatMap(x => x.categories));
  for (const c of ['税金','社会保障','年金','医療','雇用','子育て','教育','家族制度','行政','デジタル','経済','安全保障','皇室']) assert.ok(categories.has(c), c);
});
test('unpassed proposals cannot acquire enacted or waiting flags', () => {
  for (const original of [a, historical]) {
    for (const flag of ['enacted', 'pending']) {
      const x = structuredClone(original);
      const topic = x.find(x => x.slug === 'political-donations');
      topic[flag] = true;
      assert.ok(validate(x, s).includes(`${topic.slug}: unpassed proposal flags`));
    }
  }
});

test('rejected House bill remains archived and outside active or enacted results', () => {
  const topic = a.find(x => x.slug === 'worker-tax-insurance-relief');
  assert.equal(topic.status, '廃案');
  assert.equal(topic.enacted, false);
  assert.equal(topic.pending, false);
  for (const status of ['審議中', '成立済み', '施行待ち']) assert.equal(matches(topic, '', 'すべて', status), false);
  assert.ok(topic.current.text.includes('否決') && topic.current.text.includes('本院議了'));
});

// New-session bills are separate identities; an article does not make a proposal law.
test('222 session priority bills retain identities and confirmed enactment stages', () => {
  const expected = {'food-tax-worker-support': 1, 'hepatitis-b-claim-extension': 9, 'pollution-survivor-compensation': 14, 'local-public-survivor-compensation': 5, 'school-medical-compensation-limit': 8};
  for (const [slug, number] of Object.entries(expected)) {
    const topic = a.find(x => x.slug === slug);
    assert.ok(topic, slug);
    const enacted = [5, 9, 14].includes(number);
    assert.equal(topic.lawId, enacted ? `令和8年法律第${({5:86,9:88,14:87})[number]}号（第222回国会 閣法第${number}号）` : `第222回国会 閣法第${number}号（未成立）`);
    assert.equal(topic.status, enacted ? (number === 9 ? '施行済み' : '施行待ち') : '参議院審議');
    assert.equal(topic.enacted, enacted);
    assert.equal(topic.pending, enacted && number !== 9);
    assert.equal(matches(topic, '', 'すべて', '成立済み'), enacted);
    assert.equal(matches(topic, '', 'すべて', '施行待ち'), enacted && number !== 9);
    assert.ok(topic.current.text.includes('成立'));
    assert.ok(topic.next.some(x => x.text.includes('施行')));
    assert.ok(topic.events.filter(x => x.date > topic.checkedAt).every(x => x.planned));
  }
});

test('Senate tax measures proposal stays separate from government tax bill and rejected House bill', () => {
  const x = a.find(x => x.slug === 'consumption-tax-five-percent-measures');
  assert.equal(x.lawId, '第222回国会 参法第2号（未成立）');
  assert.equal(x.status, '参議院審議');
  assert.equal(x.enacted, false); assert.equal(x.pending, false);
  assert.equal(matches(x, '消費税', '税金', '審議中'), true);
  assert.equal(matches(x, '', 'すべて', '成立済み'), false);
  assert.ok(x.changes.some(b => b.text.includes('法制上の措置')));
  const date = x.events.find(e => e.date === '2027-04-01');
  assert.equal(date.planned, true);
  assert.equal(a.find(x => x.slug === 'worker-tax-insurance-relief').status, '廃案');
});

test('local election act enactment remains distinct from promulgation and commencement', () => {
  const x = a.find(x => x.slug === 'local-election-dates-2027');
  assert.equal(x.status, '施行済み'); assert.equal(x.enacted, true); assert.equal(x.pending, false);
  assert.equal(matches(x, '', 'すべて', '審議中'), false);
  assert.equal(matches(x, '', 'すべて', '施行待ち'), false);
  assert.equal(matches(x, '', 'すべて', '成立済み'), true);
  assert.match(x.current.text, /11月18日施行/); assert.ok(x.current.refs.includes('local-elections-2027-law83'));
  assert.equal(x.events.find(e => e.date === '2026-11-11').planned, false);
  assert.equal(x.events.find(e => e.date === '2027-04-11').planned, true);
});

test('new Senate worker relief proposal does not revive the rejected same-title House bill', () => {
  const x = a.find(x => x.slug === 'worker-tax-insurance-relief-senate');
  const old = a.find(x => x.slug === 'worker-tax-insurance-relief');
  assert.equal(x.lawId, '第222回国会 参法第3号（未成立）');
  assert.equal(x.status, '参議院審議'); assert.equal(x.enacted, false); assert.equal(x.pending, false);
  assert.equal(old.status, '廃案');
  assert.equal(matches(old, '', 'すべて', '審議中'), false);
  assert.equal(matches(x, '', 'すべて', '審議中'), true);
  assert.ok(x.changes.some(b => b.text.includes('2027年分')));
  assert.ok(x.changes.some(b => b.text.includes('2028年度分')));
  assert.ok(x.current.refs.includes('sn222-3-text'));
});

test('rejected pollution amendment is not described as adopted law or commenced benefit', () => {
  for (const slug of ['police-remote-analysis','pollution-survivor-compensation','local-public-survivor-compensation']) {
    const topic = a.find(x => x.slug === slug);
    for (const event of topic.events.filter(e => e.date > topic.checkedAt)) {
      assert.equal(event.planned, true);
      assert.ok(!event.label.includes('未成立'), slug);
    }
  }
  const x = a.find(x => x.slug === 'pollution-survivor-compensation');
  assert.equal(x.status, '施行待ち'); assert.equal(x.pending, true);
  assert.match(x.current.text, /令和8年法律第87号/); assert.match(x.current.text, /2027年4月1日施行/);
  const block = x.misunderstandings.find(b => b.refs.includes('k222-14-rejected-amendment'));
  assert.match(block.text, /否決/); assert.match(block.text, /成立した改正内容として案内しません/);
});

// Newly published bills remain proposals, with distinct identities and conditional rules.
test('new electoral bill does not replace the carried-over bill or enact a fixed election date', () => {
  const x=a.find(x=>x.slug==='house-electoral-system-revision-222');
  assert.equal(x.lawId,'第222回国会 衆法第3号（未成立）');assert.equal(x.enacted,false);assert.equal(x.pending,false);
  assert.equal(a.find(x=>x.slug==='electoral-reform').lawId,historical.find(x=>x.slug==='electoral-reform').lawId);
  const text=JSON.stringify(x);for(const word of ['145','434','1.4','別の法律','第221回衆法28号'])assert.ok(text.includes(word));
});
test('street speech proposal separates excluded election campaigns and command-violation penalties', () => {
  const x=a.find(x=>x.slug==='street-speech-obstruction-bill');assert.equal(x.enacted,false);assert.equal(x.pending,false);assert.equal(x.status,'参議院審議');
  const text=JSON.stringify(x);for(const word of ['選挙運動を除く','命令に違反','6か月','20万円','3か月','不当に侵害'])assert.ok(text.includes(word));
});

test('withdrawn electoral proposal remains archived separately from the new proposal', () => {
 const old=a.find(x=>x.slug==='electoral-reform'), fresh=a.find(x=>x.slug==='house-electoral-system-revision-222');
 assert.equal(old.status,'廃案');assert.equal(old.enacted,false);assert.equal(old.pending,false);assert.equal(old.lawId,historical.find(x=>x.slug===old.slug).lawId);
 assert.ok(old.current.text.includes('撤回許可'));assert.ok(old.current.text.includes('否決や成立'));assert.ok(old.events.some(x=>x.date==='2026-11-17'&&x.label.includes('撤回許可')&&!x.planned));
 assert.equal(fresh.status,'参議院審議');assert.equal(fresh.enacted,false);assert.ok(fresh.misunderstandings.some(x=>x.text.includes('撤回が許可')));
});

// Safety distinctions for newly available primary material.
test('child allowances proposal preserves eligibility and adult allowance distinctions', () => {
 const x=a.find(x=>x.slug==='disabled-child-allowance-income-limits');
 assert.equal(x.enacted,false);assert.equal(x.pending,false);assert.equal(x.status,'参議院審議');
 assert.ok(x.changes.some(b=>b.text.includes('施行日に')&&b.text.includes('支給要件')&&b.text.includes('9月30日')));
 assert.ok(x.misunderstandings.some(b=>b.text.includes('特別障害者手当の所得制限を撤廃するものではなく')));
 assert.ok(x.changes.some(b=>b.text.includes('別途必要な法制上の措置')));
 assert.ok(x.events.filter(e=>e.date>x.checkedAt).every(e=>e.planned));
});
test('DBS system pause does not postpone legal commencement or invent an alternative process',()=>{
 const x=a.find(x=>x.slug==='child-safety-dbs');assert.equal(x.status,'施行待ち');assert.equal(x.pending,true);
 assert.ok(x.current.text.includes('システム以外の手続')&&x.current.text.includes('代替手続が既に確定したという意味ではありません'));
 assert.ok(x.current.text.includes('法律の施行延期や義務全体の停止を発表したものとは扱いません'));
 assert.equal(x.events.find(e=>e.date==='2026-12-25').planned,true);
});

test('new benefit proposal keeps stages, income basis and annual installments distinct',()=>{
 const x=a.find(x=>x.slug==='living-burden-relief-benefits');assert.equal(x.enacted,false);assert.equal(x.pending,false);
 const txt=JSON.stringify(x);for(const word of ['2026年度','2027年度','2029年度','436万円','202万円','年収そのものではありません','年額','2回','世帯5万円','2万円','別の法案'])assert.ok(txt.includes(word),word);
});
test('new nationality proposal preserves exceptions and does not restrict voting rights',()=>{
 const x=a.find(x=>x.slug==='national-candidacy-nationality-history');assert.equal(x.enacted,false);const txt=JSON.stringify(x);
 for(const word of ['選択宣言','期間内','投票する権利','6か月','検討条項'])assert.ok(txt.includes(word),word);
});
test('new land measures proposal is distinct and does not enact a nationwide ban',()=>{
 const x=a.find(x=>x.slug==='foreign-land-rights-measures');assert.equal(x.enacted,false);assert.ok(x.misunderstandings.some(b=>b.text.includes('閣法18号')));
 assert.ok(x.changes.some(b=>b.text.includes('外交的取組')));assert.ok(x.summary.includes('全国一律'));
});

 test('designated branch proposal keeps donor scope, exception and commencement separate',()=>{
 const x=a.find(x=>x.slug==='political-donation-designated-branches');assert.equal(x.enacted,false);assert.equal(x.pending,false);assert.equal(x.lawId,'第222回国会 参法第9号（未成立）');
 const txt=JSON.stringify(x);for(const word of ['その区域につき1つ','1,000円以下','会社等から政党','2028年1月1日','2027年10月1日','検討','40％','現行条文との照合'])assert.ok(txt.includes(word),word);
 assert.ok(!txt.includes('2,000万円'));assert.ok(a.find(x=>x.slug==='political-donations').lawId.includes('221'));
 const prev=a.find(x=>x.slug==='living-burden-relief-benefits');assert.equal(prev.enacted,false);assert.ok(prev.current.text.includes('予備審査の受理は衆院可決ではありません'));
 });

test('snow removal debt proposal preserves expense scope, temporary area extension and proposal stage',()=>{
 const x=a.find(x=>x.slug==='snow-removal-local-bond-exception');assert.equal(x.status,'参議院審議');assert.equal(x.enacted,false);assert.equal(x.pending,false);
 const txt=JSON.stringify(x);for(const word of ['総務省令','当分の間','豪雪地帯以外','公布日施行','給付','自動的','衆院通過を成立とは扱いません'])assert.ok(txt.includes(word),word);
 assert.equal(x.events.length,3);assert.ok(x.events.every(e=>!e.planned));assert.ok(x.events.some(e=>e.date==='2026-12-01'&&e.label.includes('正式受領')));const d=a.find(x=>x.slug==='political-donation-designated-branches');assert.equal(d.enacted,false);assert.ok(d.current.text.includes('予備審査受理は付託・議決・成立ではなく'));
});

test('whistleblower extension preserves legal scope, destination conditions and freelance reporting timing',()=>{
 const x=a.find(x=>x.slug==='whistleblower-freelance-protection');assert.equal(x.status,'施行済み');assert.equal(x.enacted,true);assert.equal(x.pending,false);
 const txt=JSON.stringify(x);for(const word of ['特定受託業務従事者','特定受託事業者','1年以内','行政機関','追加条件','施行前','12月1日以降','一律適用しません','自動的に無効','すべての法令違反'])assert.ok(txt.includes(word),word);
 assert.equal(x.events.find(e=>e.date==='2026-12-01').planned,false);assert.ok(x.current.text.includes('令和7年法律第62号'));
});

test('daily stages distinguish committee approval, DBS development target and future document exception',()=>{
 const x=a.find(x=>x.slug==='house-electoral-system-revision-222');assert.equal(x.status,'参議院審議');assert.equal(x.enacted,false);assert.ok(x.current.text.includes('衆院通過は成立ではなく'));assert.ok(x.events.some(e=>e.date==='2026-11-30'&&!e.planned));
 const d=a.find(x=>x.slug==='child-safety-dbs');assert.equal(d.status,'施行待ち');assert.equal(d.pending,true);const txt=JSON.stringify(d);for(const word of ['2028年度初め','目指す','紙等','詳細','14歳未満だった期間のみに','範囲を変更するものではありません','日本国籍を有する14歳以上','ランダム確認','認定対象'])assert.ok(txt.includes(word),word);assert.equal(d.events.find(e=>e.date==='2026-12-25').planned,true);
});

test('new sports proposal limits manipulation by purpose and keeps future commencement pending',()=>{
 const x=a.find(x=>x.slug==='sports-competition-integrity-bill');assert.equal(x.enacted,false);assert.equal(x.pending,false);assert.equal(x.status,'参議院審議');const t=JSON.stringify(x);for(const word of ['不正な利益','行為をしない','個人情報','不利益','2027年4月1日','新しい刑罰','賭博の合法化'])assert.ok(t.includes(word),word);assert.equal(x.events.find(e=>e.date==='2027-04-01').planned,true);
});
test('daily transition keeps final votes separate and DBS agency roles conditional',()=>{
 for(const slug of ['house-electoral-system-revision-222','snow-removal-local-bond-exception']){const x=a.find(x=>x.slug===slug);assert.equal(x.status,'参議院審議');assert.equal(x.enacted,false);assert.ok(x.events.some(e=>e.date==='2026-12-01'&&!e.planned));}
 const x=a.find(x=>x.slug==='child-safety-dbs');const t=JSON.stringify(x);for(const word of ['7-8-2','一律の確認義務','合理性・必要性','派遣先','132頁'])assert.ok(t.includes(word),word);assert.equal(x.pending,true);
});

test('police final passage remains separate from unconfirmed promulgation and commencement',()=>{
 const x=a.find(x=>x.slug==='police-remote-analysis');assert.equal(x.status,'成立');assert.equal(x.enacted,true);assert.equal(x.pending,true);assert.ok(matches(x,'','すべて','成立済み'));assert.ok(!matches(x,'','すべて','審議中'));assert.match(x.lawId,/法律番号未確認/);for(const word of ['賛成226','反対14','公布日','施行','現在使える新権限として説明しません'])assert.ok(JSON.stringify(x).includes(word),word);assert.ok(x.events.some(e=>e.date==='2026-12-02'&&e.label.includes('成立')&&!e.planned));
});
test('committee referrals and food hearing schedule never imply passage or established costs',()=>{
 for(const slug of ['important-land-acquisition-controls','bo-information-bill']){const x=a.find(x=>x.slug===slug);assert.equal(x.enacted,false);assert.equal(x.pending,false);assert.match(x.current.text,/付託は可決・成立/);assert.ok(x.events.some(e=>e.date==='2026-12-02'&&!e.planned));}
 const x=a.find(x=>x.slug==='food-tax-worker-support');assert.equal(x.enacted,false);assert.equal(x.pending,false);const t=JSON.stringify(x);for(const word of ['参考人','日程だけ','未成立','特例公債','費目別金額','地方特例交付金','地方交付税','特別区','実測費用'])assert.ok(t.includes(word),word);assert.ok(!x.events.some(e=>e.date==='2026-12-03'&&!e.planned));
});
