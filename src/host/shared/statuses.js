import { createError } from './errors.js'

export const ARTICLE_STATUSES = ['idea', 'outline', 'drafting', 'in_review', 'ready', 'publishing', 'published', 'archived', 'needs_revision']

export const ARTICLE_TRANSITIONS = {
  idea: ['outline'],
  outline: ['drafting'],
  drafting: ['in_review'],
  in_review: ['drafting', 'ready'],
  ready: ['publishing', 'in_review', 'archived'],
  publishing: ['published', 'ready'],
  published: ['needs_revision', 'archived'],
  needs_revision: ['in_review', 'ready', 'archived'],
  archived: [],
}

export function canTransitionArticle(from, to) {
  return (ARTICLE_TRANSITIONS[from] ?? []).includes(to)
}

export function assertArticleTransition(from, to) {
  if (!canTransitionArticle(from, to)) {
    throw createError('invalid_state_transition', `文章状态不可从 ${from} 迁移到 ${to}`, { from, to })
  }
  return true
}

export const IDEA_STATUSES = ['idea', 'writing', 'ready', 'published', 'dropped']
export const IDEA_TO_ARTICLE_STATUS = { idea: 'idea', writing: 'drafting', ready: 'ready', published: 'published' }

export function mapIdeaStatusToArticleStatus(ideaStatus) {
  if (Object.hasOwn(IDEA_TO_ARTICLE_STATUS, ideaStatus)) return IDEA_TO_ARTICLE_STATUS[ideaStatus]
  throw createError('invalid_state_transition', `选题状态 ${ideaStatus} 不可转换为文章`, { from: ideaStatus, to: 'article' })
}

export const DIRECT_ARTICLE_INITIAL_STATUSES = ['idea', 'outline']

export const PUBLICATION_STATUSES = ['pending', 'queued', 'draft_pushed', 'published', 'manual_done', 'failed', 'stale', 'not_applicable']
export const STALE_ELIGIBLE_STATUSES = ['published', 'draft_pushed', 'manual_done']
export const ACTIVE_PUBLICATION_STATUSES = ['pending', 'queued', 'published', 'draft_pushed', 'manual_done', 'stale']
export const RESETTABLE_PUBLICATION_STATUSES = ['failed', 'not_applicable']
export const PUBLISHED_PUBLICATION_STATUSES = ['published', 'manual_done']

export function isStaleEligiblePublication(status) {
  return STALE_ELIGIBLE_STATUSES.includes(status)
}

export function isPublishedPublication(status) {
  return PUBLISHED_PUBLICATION_STATUSES.includes(status)
}

export const TASK_TYPES = ['revise', 'content']
export const TASK_STATUSES = ['todo', 'doing', 'blocked', 'review', 'done']
export const JOB_TYPES = ['site.preview_build', 'site.sync_build', 'site.deploy', 'wechat.prepare', 'manual-export.prepare', 'yuque.refresh']
export const RETRYABLE_PREPARE_JOB_TYPES = ['site.preview_build', 'wechat.prepare', 'manual-export.prepare']
export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled', 'interrupted']
