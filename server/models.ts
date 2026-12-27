import type { Mode } from '../shared/types'

/**
 * 頼みごとごとの、使うモデルと考える深さ。変えたい時は、この表だけを直す。
 * 名前は別名（opus、sonnet、haiku）で書く。新しい版が出ると、Claude Codeの方で切り替わる。
 *
 * - haiku：読む量が少なく、間違えてもすぐ直せる、名前付けや仕分け
 * - sonnet：渡した文の範囲で済む、訳、候補出し、言い直し、考えの弱い所の指摘。Webで資料を探すだけのもの
 * - opus：問いと答えのずれの判断、記事の筋と文と図、広く調べてまとめるもの
 *
 * 2026-12-26に、10の頼みごとを本物のAIで比べて決めた。訳はHaikuだと数の言い方を取り違え、「調べる」はSonnetだと要の研究を見落とした。
 */
export type Model = 'haiku' | 'sonnet' | 'opus'
export type Effort = 'low' | 'medium' | 'high'
export interface Use { model: Model; effort: Effort }
const use = (model: Model, effort: Effort): Use => ({ model, effort })

export const MODELS = {
  // AIと話す
  'chat.ask': use('sonnet', 'low'),
  'chat.deep': use('sonnet', 'medium'),
  'chat.find': use('sonnet', 'medium'),
  'chat.survey': use('opus', 'medium'),
  'chat.strong': use('opus', 'high'),
  'talk.title': use('haiku', 'low'),
  // 読む、調べる
  'read.ja': use('sonnet', 'low'),
  'assist.quotes': use('sonnet', 'low'),
  'assist.checks': use('sonnet', 'medium'),
  'assist.map': use('sonnet', 'medium'),
  'assist.gap': use('opus', 'medium'),
  // 組み立てる
  'plan.outlines': use('opus', 'medium'),
  'plan.conclusion': use('sonnet', 'medium'),
  'plan.notes': use('opus', 'medium'),
  // 記事
  'article.chapter': use('opus', 'medium'),
  'article.section': use('opus', 'medium'),
  'article.recast': use('opus', 'medium'),
  'article.make': use('opus', 'medium'),
  'article.fix': use('sonnet', 'medium'),
  'article.answer': use('sonnet', 'medium'),
  'article.shapes': use('sonnet', 'low'),
  // 書き出し
  'out.look': use('sonnet', 'medium'),
  'out.posts': use('sonnet', 'medium'),
  // 記事の一覧
  'shelf.ask': use('sonnet', 'low'),
  'shelf.themes': use('haiku', 'low'),
  'shelf.dues': use('sonnet', 'low'),
} satisfies Record<string, Use>
export type Job = keyof typeof MODELS

export const chatJob = (mode: Exclude<Mode, 'pick'>, strong?: boolean): Job => (strong ? 'chat.strong' : `chat.${mode}`)

/** 混み合っている時の代わり */
export const SPARE: Record<Model, Model> = { haiku: 'sonnet', sonnet: 'opus', opus: 'sonnet' }
