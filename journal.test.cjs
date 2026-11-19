'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { JournalData, journalText, journalExcerpt } = require('./journal.js');
function setup(initial = {}, options = {}) {
  const files = new Map(), contents = new Map(), metadata = new Map(), reads = [];
  function add(path, raw, mtime = 1) {
    const file = { path, basename: path.split('/').pop().replace(/\.md$/, ''), extension: 'md', stat: { mtime, size: raw.length } };
    files.set(path, file); contents.set(path, raw); return file;
  }
  Object.entries(initial).forEach(([path, raw]) => add(path, raw));
  const vault = {
    getMarkdownFiles: () => [...files.values()].filter(f => f.extension === 'md'),
    getAbstractFileByPath: path => files.get(path),
    read: async file => { reads.push(file.path); return contents.get(file.path); },
    createFolder: async path => { if (files.has(path)) throw Error('exists'); files.set(path, { path, children: [] }); },
    create: async (path, raw) => { if (files.has(path)) throw Error('exists'); return add(path, raw); }
  };
  const app = { vault, metadataCache: { getFileCache: file => ({ frontmatter: metadata.get(file.path) }) } };
  return { data: new JournalData(app, { legacyPhd: '2-Areas/学业/学习规划/某人的读博日记.md', ...options }), app, vault, add, files, contents, reads, metadata };
}

test('text excludes YAML, comments, images and boilerplate but preserves prose, aliases, meaningful headings and code keywords', () => {
  const raw = '---\nsecret: metadata\n---\n%% hidden %%\n<!-- hidden -->\n# 2000-01-01\n> 不必写完整的一天。留下一点只有今天才有的东西。\n> [!NOTE] 今天的特殊之处\n> -\n## Log\n## 微电极实验\n今天发现 [[路径/标题|相关证据]]。\n![private](https://example.test/img.png)\n![[pic.png]]\n```python\nprint("实验")\n```\n## 空标题\n[读博日记](obsidian://dr-shi-life?section=phd) · [恋爱日记](obsidian://dr-shi-life?section=love)';
  const text = journalText(raw);
  assert.match(text, /微电极实验/); assert.match(text, /相关证据/); assert.match(text, /print\("实验"\)/);
  for (const hidden of ['secret', 'hidden', 'example.test', 'pic.png', 'Log', '特殊之处', '空标题', 'obsidian://', '不必写']) assert.equal(text.includes(hidden), false, hidden);
  assert.equal(journalText('## Log\n## Todo\n## 思考\n> -\n'), '');
});

test('excerpt centers keyword context and counts Unicode characters without breaking emoji', () => {
  assert.equal(journalExcerpt('😀😀😀😀', '', 2), '😀😀…');
  const excerpt = journalExcerpt('前'.repeat(100) + '关键词' + '后'.repeat(100), '关键词', 30);
  assert.match(excerpt, /关键词/); assert.ok(excerpt.startsWith('…')); assert.ok(excerpt.endsWith('…'));
  assert.equal(journalExcerpt('short'), 'short');
});

test('list classifies date prefix and theme metadata, excludes navigation/private/future/invalid and never dates legacy diary', async () => {
  const s = setup({
    '日志/2000/01/2000-01-02 周日.md': 'new', '日志/2000-01-01.md': 'old',
    '日志/2099-01-01.md': 'future', '日志/2000-02-30.md': 'bad', '日志/日记主页.md': 'nav', '日志/.hidden/2000-01-03.md': 'hidden',
    '2-Areas/学业/读博日记/无日期.md': 'topic', '2-Areas/学业/读博日记/2000-02-01.md': 'dated',
    '2-Areas/学业/读博日记/README.md': 'nav', '2-Areas/学业/学习规划/某人的读博日记.md': 'legacy',
    '2-Areas/生活系统/恋爱日记/2000-02-01.md': 'love', '其他/2000-01-02.md': 'unrelated'
  });
  s.metadata.set('2-Areas/学业/读博日记/无日期.md', { date: '2000-03-01' });
  s.metadata.set('2-Areas/学业/学习规划/某人的读博日记.md', { date: '2000-04-01' });
  assert.deepEqual((await s.data.list('journal')).map(e => e.date), ['2000-01-02', '2000-01-01']);
  assert.deepEqual((await s.data.list('phd')).map(e => e.date), ['2000-03-01', '2000-02-01', null]);
  assert.equal((await s.data.list('love')).length, 1);
  assert.ok(!s.reads.some(p => p.includes('2099') || p.includes('README') || p.includes('unrelated')));
});

test('day exposes future metadata without reading content or attaching undated legacy to today', () => {
  const s = setup({ '日志/2099-01-01.md': 'future', '2-Areas/生活系统/恋爱日记/2099-01-01.md': 'future theme', '2-Areas/学业/学习规划/某人的读博日记.md': 'old' });
  const result = s.data.day('2099-01-01');
  assert.equal(result.journal.length, 1); assert.equal(result.love.length, 1); assert.equal(result.phd.length, 0);
  assert.deepEqual(Object.keys(result.journal[0]).sort(), ['date', 'mtime', 'name', 'path']);
  assert.deepEqual(s.reads, []);
});

test('cache keys track mtime and size and invalidate supports one path or whole cache', async () => {
  const path = '日志/2000-01-01.md'; const s = setup({ [path]: 'one' });
  await s.data.list('journal'); await s.data.list('journal'); assert.equal(s.reads.length, 1);
  s.contents.set(path, 'two'); s.files.get(path).stat.mtime++;
  assert.equal((await s.data.list('journal'))[0].text, 'two');
  s.contents.set(path, 'longer'); s.files.get(path).stat.size = 6;
  assert.equal((await s.data.list('journal'))[0].text, 'longer');
  s.data.invalidate(path); await s.data.list('journal');
  s.data.invalidate(); await s.data.list('journal'); assert.equal(s.reads.length, 5);
});

test('full list is not truncated, bounded to eight reads and reports real counts', async () => {
  const s = setup();
  for (let i = 0; i < 81; i++) s.add(`2-Areas/学业/读博日记/entry-${i}.md`, `body ${i}`, i);
  let active = 0, max = 0; const original = s.vault.read;
  s.vault.read = async f => { active++; max = Math.max(max, active); await new Promise(r => setImmediate(r)); const raw = await original(f); active--; return raw; };
  const progress = []; const result = await s.data.list('phd', { onscan: p => progress.push(p) });
  assert.equal(result.length, 81); assert.ok(max <= 8); assert.equal(result[0].mtime, 80);
  assert.equal(progress[0].done, 0); assert.equal(progress.at(-1).done, 81); assert.equal(progress.at(-1).percent, 100);
});

test('a failed read reports the path and does not return a silently partial result', async () => {
  const s = setup({ '日志/2000-01-01.md': 'one' }); s.vault.read = async () => { throw Error('disk unavailable'); };
  await assert.rejects(s.data.list('journal'), /读取日记失败：日志\/2000-01-01.md.*disk unavailable/);
});

test('daily create reuses any existing matching date and never overwrites content', async () => {
  const path = '日志/旧目录/2000-01-01 老日记.md'; const s = setup({ [path]: 'original' });
  const file = await s.data.create('journal', '2000-01-01');
  assert.equal(file.path, path); assert.equal(s.contents.get(path), 'original'); assert.deepEqual(s.reads, []);
});

test('daily create uses defaults, nested folders, template date/time replacements and creates only on demand', async () => {
  const s = setup({ 'Obsidian/日记模板.md': '# {{date:YYYY-MM-DD}}\n{{date}} at {{time}}' });
  assert.deepEqual(s.data.day('2000-01-01').journal, []); assert.equal(s.files.size, 1);
  const file = await s.data.create('journal', '2000-01-01');
  assert.equal(file.path, '日志/2000/01/2000-01-01.md');
  assert.match(s.contents.get(file.path), /^# 2000-01-01\n2000-01-01 at \d{2}:\d{2}$/);
  assert.ok(s.files.has('日志/2000/01'));
});

test('daily settings and custom formatter determine safe destination', async () => {
  const s = setup({}, { getDailySettings: () => ({ folder: '日志/定制', format: 'CUSTOM', template: '' }), formatDate: (date, format) => format === 'CUSTOM' ? `${date.slice(0, 4)}/${date}` : date });
  assert.equal((await s.data.create('journal', '2000-01-02')).path, '日志/定制/2000/2000-01-02.md');
});

test('theme creates independent titled or untitled date files, deduplicates lifecycle frontmatter and reuses same name', async () => {
  const s = setup({ 'Obsidian/模板/读博日记模板.md': '---\ntype: old\nstatus: draft\nstatus: stale\ndate: old\ncreated: old\nupdated: old\ntags: [phd]\n---\n# {{date}}\n', 'Obsidian/模板/恋爱日记模板.md': '## 记录\n' });
  const file = await s.data.create('phd', '2000-01-01', '第一次实验');
  assert.equal(file.path, '2-Areas/学业/读博日记/2000-01-01 第一次实验.md');
  const raw = s.contents.get(file.path);
  assert.match(raw, /type: phd-journal\nstatus: active\ndate: 2000-01-01\ncreated: \d{4}-\d{2}-\d{2}\nupdated:/);
  assert.equal((raw.match(/^status:/gm) || []).length, 1);
  assert.match(raw, /tags: \[phd\]/); assert.equal((raw.match(/^created:/gm) || []).length, 1);
  assert.equal((await s.data.create('phd', '2000-01-01', '第一次实验')).path, file.path);
  assert.equal((await s.data.create('love', '2000-01-01')).path, '2-Areas/生活系统/恋爱日记/2000-01-01.md');
});

test('invalid dates, titles, settings and formatted traversal fail before creation', async () => {
  const s = setup();
  for (const date of ['2000-02-30', '2000-01-01/../x', '2000-1-1', '2000-01-01\n']) await assert.rejects(s.data.create('phd', date), /日期/);
  for (const title of ['../escape', 'a/b', 'a\\b', 'a\nb', 'nul', 'bad:thing']) await assert.rejects(s.data.create('phd', '2000-01-01', title));
  await assert.rejects(s.data.create('other', '2000-01-01'), /类型/);
  const bad = setup({}, { getDailySettings: () => ({ folder: '../outside' }) });
  await assert.rejects(bad.data.create('journal', '2000-01-01'), /不安全/);
  const format = setup({}, { formatDate: () => '../escape' });
  await assert.rejects(format.data.create('journal', '2000-01-01'), /不安全/);
  assert.equal(s.files.size, 0);
});

test('concurrent creator is reused without overwriting its content', async () => {
  const s = setup({ 'Obsidian/模板/恋爱日记模板.md': 'template' });
  s.vault.create = async path => { s.add(path, 'concurrent winner'); throw Error('exists'); };
  const file = await s.data.create('love', '2000-01-01'); assert.equal(s.contents.get(file.path), 'concurrent winner');
});

test('image-only and attachment-only diaries remain nonempty without exposing asset paths or URLs', async () => {
  const s = setup({
    '日志/2000-01-01.md': '## Log\n![[attachments/very/long/private-path.png|300]]',
    '日志/2000-01-02.md': '![description](https://example.test/private/image.png)',
    '日志/2000-01-03.md': '![[attachments/private-report.pdf]]'
  });
  const entries = await s.data.list('journal');
  assert.equal(entries.length, 3);
  for (const entry of entries) {
    assert.equal(entry.empty, false);
    assert.equal(entry.text, '〔图片或附件〕');
    assert.equal(entry.excerpt, '〔图片或附件〕');
    assert.equal(entry.text.includes('private'), false);
  }
});

test('blank list markers and empty checkboxes do not make templates nonempty; actual list content survives', () => {
  assert.equal(journalText('## Log\n-\n*\n+\n- [ ]\n* [x]\n1.\n2) [ ]\n## Todo\n'), '');
  assert.match(journalText('- 实验记录\n- [ ] 提交作业\n1. 实验结果'), /实验记录/);
  assert.match(journalText('- 实验记录\n- [ ] 提交作业\n1. 实验结果'), /提交作业/);
});

test('optional read tolerance retains explicit failed entries, completes progress and retries failures while caching successes', async () => {
  const good = '日志/2000-01-01.md', bad = '日志/2000-01-02.md';
  const s = setup({ [good]: 'readable', [bad]: 'eventually available' });
  const original = s.vault.read;
  let failures = 0, unavailable = true;
  s.vault.read = async file => {
    if (file.path === bad && unavailable) { failures++; throw Error('UNKNOWN'); }
    return original(file);
  };
  const progress = [];
  const first = await s.data.list('journal', { tolerateReadErrors: true, onscan: p => progress.push(p) });
  assert.equal(first.length, 2);
  const failed = first.find(entry => entry.path === bad);
  assert.equal(failed.empty, false); assert.equal(failed.text, ''); assert.equal(failed.excerpt, '');
  assert.match(failed.error, /读取日记失败：日志\/2000-01-02.md（UNKNOWN）/);
  assert.equal(first.find(entry => entry.path === good).text, 'readable');
  assert.equal(progress.at(-1).done, 2); assert.equal(progress.at(-1).total, 2); assert.equal(progress.at(-1).percent, 100);
  await s.data.list('journal', { tolerateReadErrors: true });
  assert.equal(failures, 2); assert.equal(s.reads.filter(path => path === good).length, 1);
  unavailable = false;
  const recovered = await s.data.list('journal', { tolerateReadErrors: true });
  assert.equal(recovered.find(entry => entry.path === bad).text, 'eventually available');
  assert.equal(recovered.find(entry => entry.path === bad).error, undefined);
  assert.equal(s.reads.filter(path => path === good).length, 1);
});
