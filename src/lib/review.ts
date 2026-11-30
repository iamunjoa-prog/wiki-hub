import type { ProposalPr, PublicHit } from '../types'

/** 문서 제안의 상세·승인·반려 (`/api/proposals`) — 응답 형태의 원본은 server/review.ts */

export interface Permission {
  allowed: boolean
  /** 막혔을 때만 */
  code: string | null
  message: string | null
}

export interface DocSide {
  title: string
  version: number | null
  body: string
  frontmatter: string
}

export interface ProposalDetail {
  proposal: ProposalPr
  /** 승인·반려 요청에 그대로 돌려보낸다 */
  headSha: string
  docPath: string
  change: 'added' | 'modified'
  before: DocSide | null
  after: DocSide
  approval: Permission
  rejection: Permission
}

export type Decision =
  | { action: 'approve'; prNumber: number; headSha: string }
  | { action: 'reject'; prNumber: number; headSha: string; reason: string }

export class ReviewError extends Error {
  constructor(
    message: string,
    /** 서버가 코드를 주지 않았거나 연결하지 못했으면 null */
    readonly code: string | null,
    readonly blocks: PublicHit[] = [],
  ) {
    super(message)
    this.name = 'ReviewError'
  }
}

async function call<T>(url: string, init: RequestInit | undefined, ok: (data: T) => boolean, fallback: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch {
    throw new ReviewError('허브에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요', null)
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; code?: string; blocks?: PublicHit[] }) | null
  if (res.ok && data && ok(data)) return data
  throw new ReviewError(data?.error || fallback, data?.code ?? null, Array.isArray(data?.blocks) ? data.blocks : [])
}

export const fetchProposalDetail = (prNumber: number) =>
  call<ProposalDetail>(
    `/api/proposals?number=${prNumber}`,
    undefined,
    (d) => typeof d.headSha === 'string' && Boolean(d.after && d.approval && d.rejection),
    '바뀐 내용을 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요',
  )

export const decideProposal = (decision: Decision) =>
  call<{ prNumber: number; prUrl: string; status: 'approved' | 'rejected' }>(
    '/api/proposals',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(decision) },
    (d) => d.status === 'approved' || d.status === 'rejected',
    '처리하지 못했습니다. 새로고침해 상태를 확인한 뒤 다시 시도해 주세요',
  )
