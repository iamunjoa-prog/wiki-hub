import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { TopBar } from '../components/AppShell'
import { ProposalReview, type ReviewNotice } from '../components/ProposalReview'
import { categories } from '../data/docs'
import { systemGroups } from '../data/systems'
import { useApp } from '../store/AppStore'
import type { CategoryId } from '../types'

function RejectModal({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  return (
    <div className="modal-back" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <span className="label strong">반려 사유</span>
        </div>
        <div className="modal-body">
          <textarea
            className="field"
            style={{ minHeight: 80 }}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="요청자가 무엇을 고쳐야 하는지 적어 주세요"
            autoFocus
          />
          <div className="form-actions">
            <button className="btn primary" disabled={!reason.trim()} onClick={() => onConfirm(reason.trim())}>
              반려 처리
            </button>
            <button className="btn" onClick={onCancel}>
              취소
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Approvals() {
  const {
    session,
    docs,
    sheets,
    proposals,
    proposalsError,
    proposalsLoading,
    proposalReview,
    ensureProposals,
    refreshProposals,
    promotions,
    systemRequests,
    decidePromotion,
    decideSystemRequest,
  } = useApp()
  const [tab, setTab] = useState<'docs' | 'sheets' | 'systems' | 'admin'>('docs')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [category, setCategory] = useState<CategoryId>('promotion')
  const [busy, setBusy] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [notice, setNotice] = useState<ReviewNotice | null>(null)
  // 방금 처리한 제안은 목록을 다시 읽기 전에도 바로 뺀다
  const [decided, setDecided] = useState<number[]>([])
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => ensureProposals(), [ensureProposals])

  const pendingDocs = (proposals ?? [])
    .filter((p) => p.status === 'pending' && !decided.includes(p.prNumber))
    .map((p) => ({ ...p, id: `pr-${p.prNumber}` }))
  const pendingSheets = promotions.filter((p) => p.status === 'pending')
  const pendingSystems = systemRequests.filter((r) => r.status === 'pending')
  const list = tab === 'docs' ? pendingDocs : tab === 'systems' ? pendingSystems : pendingSheets

  // 보고 있던 요청이 남아 있으면 새로고침해도 그대로 둔다
  const listKey = list.map((item) => item.id).join()
  useEffect(() => {
    setSelectedId((prev) => (list.some((item) => item.id === prev) ? prev : (list[0]?.id ?? null)))
  }, [tab, listKey])

  if (session.role !== 'admin') return <Navigate to="/" replace />

  const proposal = pendingDocs.find((p) => p.id === selectedId)
  const promotion = pendingSheets.find((p) => p.id === selectedId)
  const systemRequest = pendingSystems.find((r) => r.id === selectedId)
  const sheet = promotion ? sheets.find((s) => s.id === promotion.sheetId) : undefined

  const approve = async () => {
    setBusy(true)
    if (promotion) await decidePromotion(promotion.id, 'approved', { category })
    else if (systemRequest) await decideSystemRequest(systemRequest.id, 'approved')
    setBusy(false)
  }

  const reject = async (reason: string) => {
    setRejecting(false)
    setBusy(true)
    if (promotion) await decidePromotion(promotion.id, 'rejected', { reason })
    else if (systemRequest) await decideSystemRequest(systemRequest.id, 'rejected', reason)
    setBusy(false)
  }

  return (
    <>
      <TopBar />
      <div className="content flush" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="panel-head" style={{ flex: 'none' }}>
          <span className="label strong">승인 관리</span>
          <span className="tag solid">관리자 전용</span>
          <span className="mono" style={{ marginLeft: 'auto', fontSize: 11 }}>
            대기 {pendingDocs.length + pendingSheets.length + pendingSystems.length}건
          </span>
          {tab === 'docs' && (
            <button
              className="btn sm"
              disabled={proposalsLoading}
              onClick={() => {
                setNotice(null)
                setRefreshKey((k) => k + 1)
                void refreshProposals()
              }}
            >
              {proposalsLoading ? '읽는 중…' : '새로고침'}
            </button>
          )}
        </div>

        {tab === 'docs' && (proposalsError || proposalsLoading) && (
          <div className={proposalsError ? 'err' : 'hint'} style={{ flex: 'none', margin: 10 }}>
            {proposalsError ? `제안 목록을 읽지 못했습니다 — ${proposalsError}` : '제안 목록을 읽는 중…'}
          </div>
        )}

        {tab === 'docs' && notice && (
          <div className={`banner ${notice.ok ? 'ok' : 'danger'} review-notice`} role={notice.ok ? 'status' : 'alert'}>
            <span>{notice.text}</span>
          </div>
        )}

        <div className="tabs" style={{ flex: 'none' }}>
          <button className={`tab${tab === 'docs' ? ' on' : ''}`} onClick={() => setTab('docs')}>
            문서 수정 {pendingDocs.length}
          </button>
          <button className={`tab${tab === 'sheets' ? ' on' : ''}`} onClick={() => setTab('sheets')}>
            편성표 승격 {pendingSheets.length}
          </button>
          <button className={`tab${tab === 'systems' ? ' on' : ''}`} onClick={() => setTab('systems')}>
            시스템 등록 {pendingSystems.length}
          </button>
          <button className={`tab${tab === 'admin' ? ' on' : ''}`} onClick={() => setTab('admin')}>
            카테고리·권한
          </button>
        </div>

        {tab === 'admin' ? (
          <div className="content">
            <div className="panel" style={{ maxWidth: 520 }}>
              <div className="panel-head">
                <span className="label strong">카테고리</span>
              </div>
              {categories.map((c) => (
                <div key={c.id} className="row">
                  <span className="grow">{c.label}</span>
                  <span className="muted">{docs.filter((d) => d.category === c.id).length}건</span>
                </div>
              ))}
              <div className="hint" style={{ margin: 12 }}>
                카테고리 추가·삭제와 권한 부여는 이번 범위에서 조회만 제공합니다
              </div>
            </div>
          </div>
        ) : (
          <div className="approve-split">
            <div className="approve-list">
              {list.map((item) => (
                <button
                  key={item.id}
                  className={`approve-item${item.id === selectedId ? ' on' : ''}`}
                  onClick={() => {
                    setSelectedId(item.id)
                    setNotice(null)
                  }}
                >
                  <span>
                    {'docTitle' in item ? item.docTitle : 'sheetName' in item ? item.sheetName : item.name}
                  </span>
                  <span className="who">
                    {item.requestedBy} · {item.requestedAt.slice(5)}
                  </span>
                </button>
              ))}
              {list.length === 0 && <div className="empty">대기 중인 요청이 없습니다</div>}
            </div>

            {proposal ? (
              <ProposalReview
                key={proposal.prNumber}
                proposal={proposal}
                review={proposalReview}
                refreshKey={refreshKey}
                onNotice={setNotice}
                onDecided={(n) => {
                  setDecided((prev) => [...prev, n])
                  void refreshProposals()
                }}
                onStale={() => void refreshProposals()}
              />
            ) : (
              <div className="approve-detail">
                {promotion && sheet && (
                  <>
                    <div>
                      <div style={{ font: '700 14px var(--mono)' }}>{promotion.sheetName} 승격</div>
                      <div className="mono muted" style={{ fontSize: 10.5, marginTop: 5 }}>
                        {promotion.requestedBy} · {promotion.requestedAt} · {sheet.gnb} · {sheet.ownerName}
                      </div>
                    </div>
                    <div className="embed" style={{ height: 140 }}>
                      미리보기 영역
                      <br />
                      {sheet.type === 'sheet' ? '구글 시트 iframe' : '담당자 개발 화면 iframe'}
                    </div>
                    <div className="form-row">
                      <span className="label strong">배치 카테고리</span>
                      <select
                        className="field"
                        style={{ maxWidth: 240 }}
                        value={category}
                        onChange={(e) => setCategory(e.target.value as CategoryId)}
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                {systemRequest && (
                  <>
                    <div>
                      <div style={{ font: '700 14px var(--mono)' }}>
                        {systemRequest.name} {systemRequest.targetSystemId ? '접속 주소 등록' : '등록'}
                      </div>
                      <div className="mono muted" style={{ fontSize: 10.5, marginTop: 5 }}>
                        {systemRequest.requestedBy} · {systemRequest.requestedAt} ·{' '}
                        {systemGroups.find((g) => g.id === systemRequest.group)?.label} · {systemRequest.access}
                      </div>
                    </div>
                    <div className="hint">{systemRequest.desc}</div>
                    <div className="hint">
                      접속 주소 —{' '}
                      <a href={systemRequest.url} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>
                        {systemRequest.url} ↗
                      </a>
                      <br />
                      {systemRequest.targetSystemId ? (
                        <>
                          승인하면 <b>{systemRequest.name}</b> 카드에 접속 주소가 붙어 모두에게 보입니다.
                        </>
                      ) : (
                        <>
                          승인하면 <b>{systemGroups.find((g) => g.id === systemRequest.group)?.label}</b> 섹션에
                          모두에게 보이는 카드로 추가됩니다.
                        </>
                      )}
                    </div>
                  </>
                )}

                {(promotion || systemRequest) && (
                  <>
                    {promotion && (
                      <div className="hint">
                        편성표 승격은 <b>요약 문서 + 원본 링크</b> 형태로 만들어지지만, 지금은 이 화면에만 표시되고 새로고침하면 사라집니다 (저장소 반영 준비 중)
                      </div>
                    )}
                    <div className="form-actions" style={{ marginTop: 'auto' }}>
                      <button className="btn primary" disabled={busy} onClick={approve}>
                        {busy ? '처리 중…' : '승인'}
                      </button>
                      <button className="btn" disabled={busy} onClick={() => setRejecting(true)}>
                        반려 (사유 입력)
                      </button>
                    </div>
                  </>
                )}

                {!promotion && !systemRequest && (
                  <div className="empty">
                    <div className="box" />
                    {list.length ? '목록에서 요청을 선택하세요' : '확인할 요청이 없습니다'}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {rejecting && <RejectModal onCancel={() => setRejecting(false)} onConfirm={reject} />}
    </>
  )
}
