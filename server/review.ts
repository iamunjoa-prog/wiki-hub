import type { Account } from './accounts.js'
import { readGithubRepo } from './env.js'
import {
  encodePath,
  gh,
  GitHubApiError,
  listProposalPrs,
  parseProposalPr,
  splitFrontmatter,
  type ProposalPr,
  type PullJson,
} from './github.js'
import { hitCounts, publicLeaks, type Hit } from './publicCheck.js'

/**
 * 문서 제안의 상세 조회·승인·반려 — 배포 api/proposals.ts 와 로컬 중계(cliBridge.ts)가 이 모듈 하나로 같은 응답을 만든다.
 * GitHub 의 영어 오류 원문은 onError(로그)로만 넘기고 화면에는 code 와 한국어 문장만 준다
 */

/** 누가 보는가 — 승인·반려는 계정 기능이 켜진 배포의 관리자만. 로컬 허브는 로그인이 없어 늘 거부한다 */
export type Viewer = { where: 'local' } | { where: 'deploy'; account: Account | null }

export type ReviewDenyCode = 'deploy-only' | 'accounts-off' | 'not-admin'

/** 승인 버튼을 막는 이유 — 권한(ReviewDenyCode) 아니면 PR 상태 */
export type ApproveBlockCode =
  | ReviewDenyCode
  | 'closed'
  | 'draft'
  | 'conflict'
  | 'checking'
  | 'checks-pending'
  | 'checks-failed'
  | 'checks-unknown'

export type ReviewErrorCode =
  | ApproveBlockCode
  | 'bad-request'
  | 'reason-required'
  | 'public-leak'
  | 'not-found'
  | 'not-proposal'
  | 'out-of-scope'
  | 'changed'
  | 'not-mergeable'
  | 'partial'
  | 'no-token'
  | 'token'
  | 'permission'
  | 'busy'
  | 'github'

export interface Permission<C = ReviewDenyCode> {
  allowed: boolean
  /** 막혔을 때만 */
  code: C | null
  message: string | null
}

export interface DocSide {
  title: string
  version: number | null
  /** 프론트매터를 뺀 본문 */
  body: string
  /** `---` 를 뺀 프론트매터 원문 — 본문 밖 변경도 승인자가 볼 수 있게 */
  frontmatter: string
}

export interface ProposalDetail {
  proposal: ProposalPr
  /** 승인·반려 요청에 그대로 돌려보낸다 */
  headSha: string
  /** `지식/` 를 뺀 상대 경로 — WikiDoc.path 와 같다 */
  docPath: string
  change: 'added' | 'modified'
  /** GitHub 의 unified diff. 너무 크면 null */
  patch: string | null
  /** 새 문서는 null */
  before: DocSide | null
  after: DocSide
  /** 열린 제안만 — 닫혔으면 null */
  mergeable: 'ok' | 'conflict' | 'checking' | null
  checks: 'success' | 'pending' | 'failure' | 'unknown' | null
  /** 이 사람이 허브에서 승인·반려할 수 있는 사람인지 */
  review: Permission
  /** 지금 이 제안을 승인할 수 있는지 */
  approval: Permission<ApproveBlockCode>
  /** 지금 이 제안을 반려할 수 있는지 */
  rejection: Permission<ReviewDenyCode | 'closed'>
}

export interface DecisionResult {
  prNumber: number
  prUrl: string
  status: 'approved' | 'rejected'
}

export interface ReviewErrorBody {
  error: string
  code: ReviewErrorCode
  blocks?: Hit[]
}

export interface Reply<T> {
  status: number
  body: T | ReviewErrorBody
}

interface Options {
  token?: string
  env?: Record<string, string | undefined>
  onError?: (message: string) => void
}

class ReviewError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 429 | 502 | 503,
    readonly code: ReviewErrorCode,
    message: string,
    readonly blocks?: Hit[],
  ) {
    super(message)
    this.name = 'ReviewError'
  }
}

const DENY_TEXT: Record<ReviewDenyCode, string> = {
  'deploy-only': '내 PC 허브에서는 승인·반려할 수 없습니다. 배포 허브에 관리자로 로그인해 주세요',
  'accounts-off': '로그인 기능이 꺼져 있어 승인·반려할 수 없습니다. 허브 설정 담당자에게 알려 주세요',
  'not-admin': '관리자만 승인·반려할 수 있습니다',
}

const BLOCK_TEXT: Record<Exclude<ApproveBlockCode, ReviewDenyCode>, string> = {
  closed: '이미 처리된 제안입니다. 새로고침해 상태를 확인해 주세요',
  draft: '아직 작성 중(초안)인 제안이라 승인할 수 없습니다',
  conflict: '다른 수정과 겹쳐 자동으로 합칠 수 없습니다. 반려한 뒤 최신 문서에서 다시 제안해 달라고 알려 주세요',
  checking: 'GitHub 이 겹치는 수정이 있는지 확인하고 있습니다. 잠시 뒤 다시 시도해 주세요',
  'checks-pending': '자동 검사가 아직 끝나지 않았습니다. 몇 분 뒤 다시 시도해 주세요',
  'checks-failed': '자동 검사에 실패한 제안이라 승인할 수 없습니다. GitHub 에서 실패 내용을 확인해 주세요',
  'checks-unknown': '자동 검사 결과를 확인하지 못해 승인할 수 없습니다. 잠시 뒤에도 같으면 허브 설정 담당자에게 알려 주세요',
}

function permissionOf(viewer: Viewer): Permission {
  const code: ReviewDenyCode | null =
    viewer.where === 'local'
      ? 'deploy-only'
      : !viewer.account
        ? 'accounts-off'
        : viewer.account.role !== 'admin'
          ? 'not-admin'
          : null
  return { allowed: code === null, code, message: code && DENY_TEXT[code] }
}

/** 승인·반려한 사람의 이름 — 권한이 없으면 여기서 끝난다 */
function reviewerName(viewer: Viewer): string {
  const permission = permissionOf(viewer)
  if (viewer.where === 'deploy' && viewer.account && permission.allowed) return plain(viewer.account.name)
  throw new ReviewError(403, permission.code!, permission.message!)
}

/** 공개 저장소의 댓글·커밋에 들어가는 글 — `@이름` 이 남에게 알림을 보내지 않게 끊는다 */
const noMention = (s: string) => s.replace(/@/g, '@​')
const plain = (s: string) => noMention(s.replace(/[\r\n]+/g, ' ').trim())

/* ── 허브 제안 읽기 ─────────────────────────────────────── */

interface Pull extends PullJson {
  number: number
  html_url: string
  title: string
  state: string
  draft?: boolean
  mergeable?: boolean | null
  mergeable_state?: string
  head: { ref: string; sha: string; repo?: { full_name?: string } | null }
  base: { ref: string; sha: string; repo?: { full_name?: string } | null }
}

interface ChangedFile {
  filename: string
  status: string
  patch?: string
}

/** createDocPR·createEditPR 이 붙이는 브랜치 이름 — 끝은 시각(36진수). 사람이 만든 docs/ 브랜치와 가른다 */
const HUB_BRANCH = /^docs\/[a-z0-9-]+-[a-z0-9]{8,9}$/
const HUB_FIRST_LINE = /^[^\n]*님이 위키 허브에서 (?:새 문서를|문서 수정을) 제안했습니다\./

/** PR 하나를 읽어 허브가 만든 문서 제안인지 본다 — 목록 규칙(parseProposalPr)보다 좁게 본다 */
async function readProposal(repo: string, token: string, prNumber: number): Promise<{ pull: Pull; proposal: ProposalPr }> {
  let pull: Pull
  try {
    pull = (await gh(`/repos/${repo}/pulls/${prNumber}`, token)) as Pull
  } catch (err) {
    if (err instanceof GitHubApiError && err.status === 404) throw new ReviewError(404, 'not-found', '그 제안을 찾지 못했습니다')
    throw err
  }
  const proposal = parseProposalPr(pull)
  const sameRepo = Boolean(pull.head.repo?.full_name) && pull.head.repo?.full_name === pull.base.repo?.full_name
  const title = proposal?.kind === 'new' ? /^새 문서: .+ \(.+\)$/ : /^문서 수정: .+ \(.+\)$/
  if (
    !proposal ||
    !sameRepo ||
    pull.base.ref !== 'main' ||
    !HUB_BRANCH.test(pull.head.ref) ||
    !title.test(pull.title) ||
    !HUB_FIRST_LINE.test(pull.body ?? '')
  )
    throw new ReviewError(404, 'not-proposal', '허브에서 올린 문서 제안이 아닙니다. GitHub 에서 확인해 주세요')
  return { pull, proposal }
}

/**
 * 변경 파일 — head SHA 를 지정해 비교하므로, 검사한 내용과 머지하는 커밋이 어긋나지 않는다.
 * 허브가 만드는 범위(지식/ 아래 .md 한 개의 추가 또는 수정)만 통과시킨다
 */
async function readChange(repo: string, token: string, pull: Pull, kind: ProposalPr['kind']) {
  // 머지된 PR 은 main 과 비교하면 차이가 없으므로 당시 기준 커밋과 비교한다
  const base = pull.state === 'open' ? 'main' : pull.base.sha
  const compare = (await gh(`/repos/${repo}/compare/${base}...${pull.head.sha}`, token)) as {
    merge_base_commit: { sha: string }
    files?: ChangedFile[]
  }
  const files = compare.files ?? []
  const file = files[0]
  const status = kind === 'new' ? 'added' : 'modified'
  if (
    files.length !== 1 ||
    file.status !== status ||
    !file.filename.startsWith('지식/') ||
    !file.filename.endsWith('.md') ||
    file.filename.split('/').includes('..')
  )
    throw new ReviewError(
      409,
      'out-of-scope',
      '문서 한 개를 추가·수정하는 범위를 벗어난 제안이라 허브에서 처리할 수 없습니다. GitHub 에서 확인해 주세요',
    )
  return { file, change: status as ProposalDetail['change'], baseSha: compare.merge_base_commit.sha }
}

async function readSide(repo: string, token: string, path: string, ref: string): Promise<DocSide> {
  const file = (await gh(`/repos/${repo}/contents/${encodePath(path)}?ref=${ref}`, token)) as { content?: string; encoding?: string }
  if (file.encoding !== 'base64' || typeof file.content !== 'string') throw new Error(`${path} 를 읽지 못했습니다`)
  const doc = splitFrontmatter(Buffer.from(file.content, 'base64').toString('utf8'))
  return { title: doc.values.title ?? '', version: Number(doc.values.version) || null, body: doc.body, frontmatter: doc.fm }
}

const mergeableOf = (pull: Pull): NonNullable<ProposalDetail['mergeable']> =>
  pull.mergeable === false || pull.mergeable_state === 'dirty' ? 'conflict' : pull.mergeable === true ? 'ok' : 'checking'

/**
 * head 커밋의 자동 검사 — 하나라도 실패면 failure, 안 끝났거나 아직 하나도 없으면 pending.
 * 읽지 못하면 unknown 이고 승인은 막는다
 */
async function readChecks(repo: string, token: string, sha: string, opts: Options): Promise<NonNullable<ProposalDetail['checks']>> {
  // 세분화 토큰은 Checks 권한이 없어 403 일 수 있다 — 공개 저장소의 검사 결과는 익명으로도 읽힌다(비공개면 그대로 실패)
  const read = (path: string) =>
    gh(path, token).catch((err) => {
      if (err instanceof GitHubApiError && err.status === 403) return gh(path, '')
      throw err
    })
  try {
    const [runs, combined] = (await Promise.all([
      read(`/repos/${repo}/commits/${sha}/check-runs?per_page=100`),
      read(`/repos/${repo}/commits/${sha}/status?per_page=100`),
    ])) as [
      { total_count: number; check_runs: Array<{ status: string; conclusion: string | null }> },
      { statuses: Array<{ state: string }> },
    ]
    const done = runs.check_runs.filter((r) => r.status === 'completed')
    if (
      done.some((r) => !['success', 'neutral', 'skipped'].includes(r.conclusion ?? '')) ||
      combined.statuses.some((s) => s.state === 'failure' || s.state === 'error')
    )
      return 'failure'
    // 한 번에 다 읽지 못했으면 통과로 보지 않는다
    if (runs.total_count > runs.check_runs.length) return 'unknown'
    if (runs.check_runs.length === 0 || done.length < runs.check_runs.length || combined.statuses.some((s) => s.state !== 'success'))
      return 'pending'
    return 'success'
  } catch (err) {
    opts.onError?.(`검사 결과 조회 실패 — ${(err as Error).message}`)
    return 'unknown'
  }
}

/** 상태만으로 정해지는 승인 차단 사유 — 상세 화면과 승인 요청이 같은 순서로 본다 */
function approveBlock(
  pull: Pull,
  checks: ProposalDetail['checks'],
): Exclude<ApproveBlockCode, ReviewDenyCode> | null {
  if (pull.state !== 'open') return 'closed'
  if (pull.draft) return 'draft'
  const mergeable = mergeableOf(pull)
  if (mergeable === 'conflict') return 'conflict'
  if (checks === 'failure') return 'checks-failed'
  if (checks === 'pending') return 'checks-pending'
  if (checks !== 'success') return 'checks-unknown'
  return mergeable === 'checking' ? 'checking' : null
}

/* ── 오류 → 응답 ────────────────────────────────────────── */

function toReply(err: unknown, opts: Options): Reply<never> {
  const fail = (status: number, code: ReviewErrorCode, error: string, blocks?: Hit[]) => ({
    status,
    body: { error, code, ...(blocks ? { blocks } : {}) },
  })
  if (err instanceof ReviewError) return fail(err.status, err.code, err.message, err.blocks)
  opts.onError?.((err as Error).message)
  if (err instanceof GitHubApiError) {
    if (err.status === 429 || /rate limit/i.test(err.message))
      return fail(429, 'busy', 'GitHub 요청이 잠깐 많았습니다. 몇 분 뒤 다시 시도해 주세요')
    if (err.status === 401)
      return fail(502, 'token', 'GitHub 연결 열쇠가 만료됐거나 잘못됐습니다. 허브 설정 담당자에게 알려 주세요')
    if (err.status === 403 || err.status === 404)
      return fail(502, 'permission', '허브의 GitHub 권한이 부족해 처리하지 못했습니다. 허브 설정 담당자에게 알려 주세요')
  }
  return fail(502, 'github', 'GitHub 에서 처리하지 못했습니다. 새로고침해 상태를 확인한 뒤 다시 시도해 주세요')
}

const NO_TOKEN = () =>
  new ReviewError(503, 'no-token', 'GitHub 연결 설정(GITHUB_TOKEN)이 없어 제안을 읽을 수 없습니다. 허브 설정 담당자에게 알려 주세요')

/* ── 조회 ───────────────────────────────────────────────── */

/** GET /api/proposals — 목록. `review` 로 화면이 승인·반려 버튼을 보일지 안다 */
export async function proposalListReply(
  viewer: Viewer,
  opts: Options,
): Promise<Reply<{ proposals: ProposalPr[]; review: Permission }>> {
  try {
    if (!opts.token) throw NO_TOKEN()
    const proposals = await listProposalPrs({ token: opts.token, env: opts.env })
    return { status: 200, body: { proposals, review: permissionOf(viewer) } }
  } catch (err) {
    return toReply(err, opts)
  }
}

function parsePrNumber(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d{1,9}$/.test(raw) ? Number(raw) : NaN
  if (!Number.isInteger(n) || n < 1) throw new ReviewError(400, 'bad-request', '제안 번호가 올바르지 않습니다')
  return n
}

/** GET /api/proposals?number=N — 이전·새 본문과 승인 가능 여부 */
export async function proposalDetailReply(rawNumber: string, viewer: Viewer, opts: Options): Promise<Reply<ProposalDetail>> {
  try {
    const prNumber = parsePrNumber(rawNumber)
    if (!opts.token) throw NO_TOKEN()
    const { token } = opts
    const repo = readGithubRepo(opts.env)
    const { pull, proposal } = await readProposal(repo, token, prNumber)
    const { file, change, baseSha } = await readChange(repo, token, pull, proposal.kind)
    const open = pull.state === 'open'
    const [before, after, checks] = await Promise.all([
      change === 'added' ? null : readSide(repo, token, file.filename, baseSha),
      readSide(repo, token, file.filename, pull.head.sha),
      open ? readChecks(repo, token, pull.head.sha, opts) : null,
    ])
    const review = permissionOf(viewer)
    const block = approveBlock(pull, checks)
    const approval: ProposalDetail['approval'] = !review.allowed
      ? review
      : { allowed: block === null, code: block, message: block && BLOCK_TEXT[block] }
    const rejection: ProposalDetail['rejection'] = !review.allowed
      ? review
      : open
        ? { allowed: true, code: null, message: null }
        : { allowed: false, code: 'closed', message: BLOCK_TEXT.closed }
    return {
      status: 200,
      body: {
        proposal,
        headSha: pull.head.sha,
        docPath: file.filename.slice('지식/'.length),
        change,
        patch: file.patch ?? null,
        before,
        after,
        mergeable: open ? mergeableOf(pull) : null,
        checks,
        review,
        approval,
        rejection,
      },
    }
  } catch (err) {
    return toReply(err, opts)
  }
}

/* ── 승인·반려 ──────────────────────────────────────────── */

const MAX_REJECT_REASON = 1_000
/** GitHub 은 병합 가능 여부를 뒤에서 계산한다 — 처음 물으면 비어 있을 수 있어 잠깐 다시 묻는다 */
const MERGEABLE_RETRIES = 2
const MERGEABLE_WAIT_MS = 1_500

const CHANGED = () =>
  new ReviewError(409, 'changed', '확인하신 뒤에 제안 내용이 바뀌었습니다. 새로고침해 다시 확인해 주세요')

export interface DecisionInput {
  action: 'approve' | 'reject'
  prNumber: number
  headSha: string
  /** 반려일 때만 */
  reason: string
}

function parseDecisionInput(raw: unknown, env: Options['env']): DecisionInput {
  const r = (raw ?? {}) as Record<string, unknown>
  const action = r.action
  if (action !== 'approve' && action !== 'reject') throw new ReviewError(400, 'bad-request', '요청 형식이 올바르지 않습니다')
  const prNumber = parsePrNumber(r.prNumber)
  const headSha = typeof r.headSha === 'string' ? r.headSha : ''
  if (!/^[0-9a-f]{40}$/.test(headSha)) throw new ReviewError(400, 'bad-request', '제안을 새로고침한 뒤 다시 시도해 주세요')
  if (action === 'approve') return { action, prNumber, headSha, reason: '' }

  const reason = typeof r.reason === 'string' ? r.reason.replace(/\r\n?/g, '\n').trim() : ''
  if (!reason) throw new ReviewError(400, 'reason-required', '반려 사유를 입력해 주세요')
  if (reason.length > MAX_REJECT_REASON)
    throw new ReviewError(400, 'bad-request', `반려 사유는 ${MAX_REJECT_REASON}자 이내로 입력해 주세요`)
  // 사유는 공개 저장소의 댓글이 된다 — 문서와 달리 금액도 막는다
  const check = publicLeaks({ title: '', body: '', reason }, { env })
  const blocks = [...check.blocks, ...check.warnings.filter((h) => h.kind === 'amount')]
  if (blocks.length) throw new ReviewError(400, 'public-leak', '공개 저장소에 올릴 수 없는 표현이 있습니다', blocks)
  return { action, prNumber, headSha, reason }
}

async function approve(repo: string, token: string, pull: Pull, input: DecisionInput, name: string, opts: Options) {
  const checks = await readChecks(repo, token, input.headSha, opts)
  let current = pull
  for (let i = 0; i < MERGEABLE_RETRIES && current.state === 'open' && mergeableOf(current) === 'checking'; i++) {
    await new Promise((done) => setTimeout(done, MERGEABLE_WAIT_MS))
    current = (await readProposal(repo, token, input.prNumber)).pull
    if (current.head.sha !== input.headSha) throw CHANGED()
  }
  const block = approveBlock(current, checks)
  if (block) throw new ReviewError(409, block, BLOCK_TEXT[block])

  try {
    // 제목을 비워 두면 GitHub 기본값(Merge pull request #N …)이라 저장소의 기존 머지 커밋과 같다
    await gh(`/repos/${repo}/pulls/${input.prNumber}/merge`, token, {
      method: 'PUT',
      body: JSON.stringify({
        merge_method: 'merge',
        sha: input.headSha,
        commit_message: `${noMention(pull.title)}\n\n허브에서 승인: ${name}`,
      }),
    })
  } catch (err) {
    if (err instanceof GitHubApiError) {
      if (err.status === 409) throw CHANGED()
      if (err.status === 405 || err.status === 422) {
        opts.onError?.(err.message)
        throw new ReviewError(
          409,
          'not-mergeable',
          'GitHub 이 지금은 합칠 수 없다고 알려 왔습니다. 새로고침해 상태를 확인하고, 계속되면 GitHub 에서 확인해 주세요',
        )
      }
    }
    throw err
  }
}

async function reject(repo: string, token: string, input: DecisionInput, name: string, opts: Options) {
  await gh(`/repos/${repo}/issues/${input.prNumber}/comments`, token, {
    method: 'POST',
    body: JSON.stringify({
      body: [`허브에서 반려했습니다. (처리: ${name})`, '', '## 반려 사유', '', noMention(input.reason)].join('\n'),
    }),
  })
  try {
    await gh(`/repos/${repo}/pulls/${input.prNumber}`, token, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) })
  } catch (err) {
    opts.onError?.((err as Error).message)
    throw new ReviewError(502, 'partial', '반려 사유는 남겼지만 제안을 닫지 못했습니다. GitHub 에서 제안을 닫아 주세요')
  }
}

/** POST /api/proposals — 승인(머지) 또는 반려(사유 댓글 뒤 닫기) */
export async function decideProposalReply(raw: unknown, viewer: Viewer, opts: Options): Promise<Reply<DecisionResult>> {
  try {
    // 권한부터 — 권한이 없으면 GitHub 을 부르지 않는다
    const name = reviewerName(viewer)
    const input = parseDecisionInput(raw, opts.env)
    if (!opts.token) throw NO_TOKEN()
    const { token } = opts
    const repo = readGithubRepo(opts.env)
    const { pull, proposal } = await readProposal(repo, token, input.prNumber)
    if (pull.state !== 'open') throw new ReviewError(409, 'closed', BLOCK_TEXT.closed)
    if (pull.head.sha !== input.headSha) throw CHANGED()
    await readChange(repo, token, pull, proposal.kind)
    if (input.action === 'approve') await approve(repo, token, pull, input, name, opts)
    else await reject(repo, token, input, name, opts)
    return {
      status: 200,
      body: { prNumber: input.prNumber, prUrl: proposal.prUrl, status: input.action === 'approve' ? 'approved' : 'rejected' },
    }
  } catch (err) {
    const reply = toReply(err, opts)
    // 걸린 표기는 로그에 남기지 않는다 — 종류별 건수만
    if (err instanceof ReviewError && err.blocks) opts.onError?.(`반려 사유 차단 · publicCheck block ${hitCounts(err.blocks)}`)
    return reply
  }
}
