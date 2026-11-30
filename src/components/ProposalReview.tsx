import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkCjkFriendly from 'remark-cjk-friendly'
import remarkGfm from 'remark-gfm'
import { ChangedBlocks } from './DiffView'
import { hitLines } from '../lib/publicCheck'
import { decideProposal, fetchProposalDetail, ReviewError, type Permission, type ProposalDetail } from '../lib/review'
import type { ProposalPr } from '../types'

export interface ReviewNotice {
  ok: boolean
  text: string
}

/** 서버 안내 문장 아래에 붙이는 "지금 할 일" 한 줄 */
const TODO: Record<string, string> = {
  'deploy-only': '배포 허브 주소로 들어가 관리자 계정으로 로그인한 뒤 승인 관리를 열어 주세요.',
  'accounts-off': '설정 담당자에게 알리고, 급하면 아래 [GitHub 에서 열기]로 처리해 주세요.',
  'not-admin': '관리자에게 확인을 부탁해 주세요.',
  closed: '[새로고침]을 눌러 목록을 다시 읽어 주세요.',
  draft: '요청자에게 작성이 끝났는지 확인해 주세요.',
  conflict: '[반려]를 누르고 사유에 "최신 문서에서 다시 제안해 주세요"라고 적어 주세요.',
  checking: '잠시 뒤 [다시 확인]을 눌러 주세요.',
  'checks-pending': '몇 분 뒤 [다시 확인]을 눌러 주세요.',
  'checks-failed': '요청자에게 알린 뒤 [반려]해 다시 제안받아 주세요.',
  'checks-unknown': '[다시 확인]을 누르고, 계속 같으면 설정 담당자에게 알려 주세요.',
}
const RECHECK = ['checking', 'checks-pending', 'checks-unknown']
/** 반려 창 안에서 고쳐 다시 보낼 수 있는 실패 */
const REASON_ERRORS = ['reason-required', 'bad-request', 'public-leak']
const MAX_REASON = 1_000

/* ── 문서 정보(프론트매터) ── */

const INFO_LABEL: Record<string, string> = {
  title: '제목',
  code: '문서 코드',
  category: '메뉴',
  version: '버전',
  updatedBy: '수정한 사람',
  updatedAt: '수정한 날',
  ownerId: '담당',
  scope: '적용 상품',
  systems: '관련 시스템',
  parent: '상위 문서',
  order: '정렬 순서',
  status: '상태',
  source: '출처',
}
/** 제안할 때마다 저절로 바뀌는 항목 */
const AUTO_KEYS = ['version', 'updatedBy', 'updatedAt']

function infoOf(frontmatter: string) {
  const info = new Map<string, string>()
  let key = ''
  for (const line of frontmatter.replace(/\r\n?/g, '\n').split('\n')) {
    const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (m) {
      key = m[1]
      info.set(key, m[2].replace(/^(["'])(.*)\1$/, '$2'))
    } else if (key && line.trim()) info.set(key, `${info.get(key)}\n${line}`.trim())
  }
  return info
}

function Changes({ detail }: { detail: ProposalDetail }) {
  const { before, after } = detail

  if (!before) {
    return (
      <>
        <span className="label strong">새 문서 미리보기</span>
        <details>
          <summary className="muted">문서 정보 보기</summary>
          <dl className="review-info hint">
            {[...infoOf(after.frontmatter)].map(([k, v]) => (
              <div key={k} style={{ display: 'contents' }}>
                <dt>{INFO_LABEL[k] ?? k}</dt>
                <dd>{v || '없음'}</dd>
              </div>
            ))}
          </dl>
        </details>
        <div className="md review-preview">
          <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkCjkFriendly]}>{after.body}</ReactMarkdown>
        </div>
      </>
    )
  }

  const norm = (s: string) => s.replace(/\r\n?/g, '\n').trim()
  const sameBody = norm(before.body) === norm(after.body)
  const was = infoOf(before.frontmatter)
  const now = infoOf(after.frontmatter)
  const keys = [...new Set([...was.keys(), ...now.keys()])].filter((k) => was.get(k) !== now.get(k))
  const notable = keys.filter((k) => !AUTO_KEYS.includes(k))
  // 항목으로 못 짚는 차이(주석·순서)는 원문 비교로라도 보여 준다
  const rawOnly = keys.length === 0 && norm(before.frontmatter) !== norm(after.frontmatter)
  const rows = (list: string[]) => (
    <dl className="review-info">
      {list.map((k) => (
        <div key={k} style={{ display: 'contents' }}>
          <dt>{INFO_LABEL[k] ?? k}</dt>
          <dd>
            {was.get(k) || '없음'} → <b>{now.get(k) || '없음'}</b>
          </dd>
        </div>
      ))}
    </dl>
  )

  return (
    <>
      {sameBody && (
        <div className="banner warn" role="status">
          <b>
            {notable.length || keys.length || rawOnly
              ? '본문은 그대로이고 문서 정보만 바뀌었습니다.'
              : '바뀐 내용을 찾지 못했습니다. [GitHub 에서 열기]로 확인해 주세요.'}
          </b>
        </div>
      )}
      {notable.length > 0 && (
        <div className="banner warn">
          <b>본문 밖에서 바뀐 문서 정보</b>
          {rows(notable)}
        </div>
      )}
      {rawOnly && (
        <>
          <span className="label strong">바뀐 문서 정보</span>
          <ChangedBlocks before={before.frontmatter} after={after.frontmatter} />
        </>
      )}
      {keys.length > notable.length && (
        <details open={sameBody}>
          <summary className="muted">버전·수정 기록 (자동으로 바뀌는 항목)</summary>
          <div className="hint">{rows(keys.filter((k) => AUTO_KEYS.includes(k)))}</div>
        </details>
      )}
      {!sameBody && <ChangedBlocks before={before.body} after={after.body} />}
    </>
  )
}

/* ── 확인 창 ── */

function ApproveModal({ title, busy, onCancel, onConfirm }: { title: string; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="modal-back" onClick={() => !busy && onCancel()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="이 제안을 승인할까요?" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <span className="label strong">이 제안을 승인할까요?</span>
        </div>
        <div className="modal-body">
          <span>「{title}」</span>
          <span>승인하면 잠시 뒤 자동 배포되어 위키에 반영됩니다. 이 화면에서는 되돌릴 수 없습니다.</span>
          <div className="form-actions">
            <button className="btn primary" disabled={busy} onClick={onConfirm}>
              {busy ? '처리 중…' : '승인하기'}
            </button>
            <button className="btn" disabled={busy} onClick={onCancel} autoFocus>
              취소
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function RejectModal({
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  busy: boolean
  error: ReviewError | null
  onCancel: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  return (
    <div className="modal-back" onClick={() => !busy && !reason.trim() && onCancel()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="반려 사유" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <span className="label strong">반려 사유 *</span>
        </div>
        <div className="modal-body">
          <textarea
            className="field"
            style={{ minHeight: 80 }}
            value={reason}
            maxLength={MAX_REASON}
            onChange={(e) => setReason(e.target.value)}
            placeholder="요청자가 무엇을 고쳐야 하는지 적어 주세요"
            aria-label="반려 사유"
            autoFocus
          />
          <span className="muted" style={{ fontSize: 12.5 }}>
            사유는 누구나 볼 수 있는 저장소에 남습니다. 금액·회사 이름은 적지 마세요.
          </span>
          {error && (
            <div className="banner danger" role="alert">
              <b>{error.message}</b>
              {hitLines(error.blocks, true, { reasonLabel: '반려 사유' }).map((line) => (
                <span key={line}>· {line}</span>
              ))}
            </div>
          )}
          <div className="form-actions">
            <button className="btn danger" disabled={busy || !reason.trim()} onClick={() => onConfirm(reason.trim())}>
              {busy ? '처리 중…' : '반려하기'}
            </button>
            <button className="btn" disabled={busy} onClick={onCancel}>
              취소
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ── 상세 ── */

export function ProposalReview({
  proposal,
  review,
  refreshKey,
  onNotice,
  onDecided,
  onStale,
}: {
  proposal: ProposalPr
  /** 목록 응답의 권한 — 승인·반려 버튼을 보일지는 이것이 정한다 */
  review: Permission | null
  /** 바뀌면 상세를 다시 읽는다 */
  refreshKey: number
  onNotice: (notice: ReviewNotice | null) => void
  onDecided: (prNumber: number) => void
  /** 처리가 어긋났다 — 목록도 다시 읽는다 */
  onStale: () => void
}) {
  const [detail, setDetail] = useState<ProposalDetail | null>(null)
  const [loadError, setLoadError] = useState<ReviewError | null>(null)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null)
  const [busy, setBusy] = useState(false)
  const [reasonError, setReasonError] = useState<ReviewError | null>(null)
  // 화면이 다시 그려지기 전의 두 번째 클릭까지 막는다
  const sending = useRef(false)

  useEffect(() => {
    let live = true
    setLoading(true)
    fetchProposalDetail(proposal.prNumber)
      .then((d) => {
        if (!live) return
        setDetail(d)
        setLoadError(null)
      })
      .catch((err: ReviewError) => {
        if (!live) return
        setDetail(null)
        setLoadError(err)
      })
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [proposal.prNumber, reload, refreshKey])

  const decide = async (action: 'approve' | 'reject', reason = '') => {
    if (!detail || sending.current) return
    sending.current = true
    setBusy(true)
    setReasonError(null)
    onNotice(null)
    const target = { prNumber: proposal.prNumber, headSha: detail.headSha }
    try {
      await decideProposal(action === 'approve' ? { action, ...target } : { action, ...target, reason })
      onNotice({
        ok: true,
        text:
          action === 'approve'
            ? `「${proposal.docTitle}」 제안을 승인했습니다. 잠시 뒤 자동 배포되어 위키에 반영됩니다.`
            : `「${proposal.docTitle}」 제안을 반려했습니다. 요청자는 내 요청 현황에서 사유를 확인할 수 있습니다.`,
      })
      onDecided(proposal.prNumber)
    } catch (e) {
      const err = e as ReviewError
      if (action === 'reject' && REASON_ERRORS.includes(err.code ?? '')) setReasonError(err)
      else {
        setDialog(null)
        onNotice({ ok: false, text: `「${proposal.docTitle}」 — ${err.message}` })
        // 내용·상태가 바뀌었을 수 있으니 다시 읽고 확인하게 한다
        setReload((n) => n + 1)
        onStale()
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const allowed = review?.allowed === true
  const blocked: Permission | null = !allowed ? review : detail && !detail.approval.allowed ? detail.approval : null

  return (
    <div className="approve-detail review">
      <div className="review-body">
        <div>
          <div style={{ font: '700 14px var(--mono)' }}>
            {proposal.docTitle}
            {proposal.docCode && <span className="muted"> · {proposal.docCode}</span>}
          </div>
          <div className="mono muted" style={{ fontSize: 10.5, marginTop: 5 }}>
            {proposal.requestedBy || '요청자 확인 불가'} · {proposal.requestedAt} · {proposal.kind === 'new' ? '새 문서' : '문서 수정'}
            {proposal.via && ` · 진입 ${proposal.via}`}
          </div>
        </div>
        <div className="hint">
          {proposal.kind === 'new' ? '등록 사유' : '수정 사유'} — {proposal.reason || '적힌 사유가 없습니다'}
        </div>
        {proposal.via === '챗봇 리포트' && (
          <div className="banner warn" role="status">
            챗봇 리포트에서 올린 문서입니다. [외부] 문장은 공개 자료, [추정] 문장은 판단입니다. 정해진 정책처럼 읽히지 않는지, 수치·회사
            이름이 남지 않았는지 아래 내용에서 확인해 주세요.
          </div>
        )}
        {loading && <div className="hint">바뀐 내용을 읽는 중…</div>}
        {loadError && (
          <div className="banner danger" role="alert">
            <b>{loadError.message}</b>
            <span>{TODO[loadError.code ?? ''] ?? '[다시 읽기]를 누르고, 계속 같으면 [GitHub 에서 열기]로 확인해 주세요.'}</span>
            <div className="form-actions">
              <button className="btn sm" disabled={loading} onClick={() => setReload((n) => n + 1)}>
                다시 읽기
              </button>
            </div>
          </div>
        )}
        {detail && <Changes key={detail.headSha} detail={detail} />}
      </div>

      <div className="review-foot">
        {blocked?.message && (
          <div className="banner warn" role="status">
            <b>{blocked.message}</b>
            {TODO[blocked.code ?? ''] && <span>지금 할 일 — {TODO[blocked.code ?? '']}</span>}
            {allowed && RECHECK.includes(blocked.code ?? '') && (
              <div className="form-actions">
                <button className="btn sm" disabled={loading} onClick={() => setReload((n) => n + 1)}>
                  {loading ? '확인하는 중…' : '다시 확인'}
                </button>
              </div>
            )}
          </div>
        )}
        <div className="form-actions">
          {allowed && (
            <>
              <button className="btn primary" disabled={busy || loading || !detail?.approval.allowed} onClick={() => setDialog('approve')}>
                승인
              </button>
              <button
                className="btn danger"
                disabled={busy || loading || !detail?.rejection.allowed}
                onClick={() => {
                  setReasonError(null)
                  setDialog('reject')
                }}
              >
                반려
              </button>
            </>
          )}
          <a className="review-link" href={proposal.prUrl} target="_blank" rel="noreferrer">
            GitHub 에서 열기 ↗
          </a>
        </div>
      </div>

      {dialog === 'approve' && (
        <ApproveModal title={proposal.docTitle} busy={busy} onCancel={() => setDialog(null)} onConfirm={() => void decide('approve')} />
      )}
      {dialog === 'reject' && (
        <RejectModal busy={busy} error={reasonError} onCancel={() => setDialog(null)} onConfirm={(r) => void decide('reject', r)} />
      )}
    </div>
  )
}
