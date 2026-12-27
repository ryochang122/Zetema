import { chmod } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Inquiry, Message } from '../shared/types'
import { args, buildPrompt, chatSystem } from '../server/ai'
import { chatJob, MODELS } from '../server/models'
import { readTitle } from '../server/title'
import { currentTalk, findTalks, messagesOf, NEW, OLD, patchTalk, starters, talksOf } from '../src/talks'

const say = (id: string, role: 'user' | 'ai', text: string, talk?: string, q?: string): Message => ({ id, role, text, ...(talk && { talk }), ...(q && { q }) })
const desk = (p: Partial<Inquiry> = {}) => ({
  id: 'd', title: '大きな問い', premises: [], resources: [], cards: {}, columns: { q1: [], q2: [], inbox: [] },
  questions: [{ id: 'q1', text: '一つ目' }, { id: 'q2', text: '二つ目' }],
  chat: [say('1', 'user', '前からある質問'), say('2', 'ai', '前の返事'), say('3', 'user', '温度は？', 't1', 'q1'), say('4', 'ai', '15℃です', 't1', 'q1'), say('5', 'user', '続き'), say('6', 'ai', '前の続き')],
  talks: [{ id: 't1', title: '冬の温度', q: 'q1' }], ...p,
} as unknown as Inquiry)

describe('会話を分ける', () => {
  it('分ける前の発言は一つの会話にまとめ、新しく話した順に並べる', () => {
    expect(talksOf(desk()).map((t) => [t.id, t.name, t.asks])).toEqual([[OLD, '前からある質問', 2], ['t1', '冬の温度', 1]])
    expect(messagesOf(desk(), OLD).map((m) => m.id)).toEqual(['1', '2', '5', '6'])
  })
  it('板では、その問いの会話だけを引き継ぐ', () => {
    expect(currentTalk(desk(), {}, null)).toBe(OLD)
    expect(currentTalk(desk(), {}, 'q1')).toBe('t1')
    expect(currentTalk(desk(), {}, 'q2')).toBe(NEW)
    expect(currentTalk(desk(), { desk: NEW }, null)).toBe(NEW)
  })
  it('消した会話は一覧から外れ、発言は残る。戻せる', () => {
    const d = patchTalk(desk(), OLD, { gone: true })
    expect(talksOf(d).map((t) => t.id)).toEqual(['t1'])
    expect(currentTalk(d, { desk: OLD }, null)).toBe('t1')
    expect(d.chat).toHaveLength(6)
    expect(talksOf(patchTalk(d, OLD, { gone: undefined }))).toHaveLength(2)
  })
  it('中身からも探せる', () => {
    expect(findTalks(desk(), talksOf(desk()), '１５℃').map((t) => t.id)).toEqual(['t1'])
  })
  it('AIに渡すのは、今の会話だけ', () => {
    const p = buildPrompt(desk(), '次', [], undefined, undefined, 't1')
    expect(p).toContain('15℃です')
    expect(p).not.toContain('前の返事')
    expect(buildPrompt(desk(), '次', [], undefined, undefined, 'new')).not.toContain('これまでの会話')
  })
  it('消した問いの会話も、一覧に残る', () => {
    expect(talksOf(desk({ questions: [] })).find((t) => t.id === 't1')?.q).toBeUndefined()
  })
})

describe('すぐ頼めること', () => {
  it('机にあるものに合わせて変わり、4つを超えない', () => {
    const d = desk({ questions: [{ id: 'q1', text: '一つ目', answer: '15℃', checks: [{ id: 'c', text: '下限の温度', cards: [] }] }] as Inquiry['questions'] })
    expect(starters(d, 'q1', { picked: 0 })[0]).toMatchObject({ label: '「下限の温度」を確かめられる資料を探して', mode: 'find', check: 'c' })
    expect(starters(d, 'q1', { picked: 0 }).some((s) => s.label.includes('反論'))).toBe(true)
    expect(starters(d, 'q1', { picked: 3, reading: 'r' }).length).toBeLessThanOrEqual(4)
    expect(starters(desk(), null, { picked: 0, reading: 'r' })[0].label).toContain('この資料')
  })
})

describe('モデル', () => {
  beforeAll(async () => { process.env.CLAUDE_BIN = join(process.cwd(), 'tests/fake-claude.mjs'); await chmod(process.env.CLAUDE_BIN, 0o755) })
  afterAll(() => { delete process.env.CLAUDE_BIN })
  it('頼みごとに合うモデルを渡し、Webを使わない頼み方には道具を渡さない', async () => {
    const a = await args(false, { system: chatSystem('ask') }, MODELS[chatJob('ask')])
    expect(a[a.indexOf('--model') + 1]).toBe('sonnet')
    expect(a[a.indexOf('--effort') + 1]).toBe('low')
    expect(a[a.indexOf('--tools') + 1]).toBe('')
    expect(a).not.toContain('--json-schema')
    expect(MODELS[chatJob('ask', true)].model).toBe('opus')
  })
  it('題名は短くし、形が違えば使わない', () => {
    expect(readTitle({ title: ' 冬の\n温度 ' })).toEqual({ title: '冬の 温度' })
    expect(readTitle({ name: 'x' })).toBeUndefined()
  })
})
