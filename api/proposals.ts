import { readGithubToken } from '../server/env.js'
import { guardApi, RATE_PROPOSAL_DETAIL, RATE_REVIEW } from '../server/guard.js'
import { MAX_FORM_BYTES } from '../server/knowledge.js'
import { decideProposalReply, proposalDetailReply, proposalListReply, type Reply } from '../server/review.js'

/**
 * 문서 제안 — 진실의 원천은 GitHub PR 이다. 허브가 따로 저장하지 않으니
 * 관리자가 GitHub 에서 직접 머지해도 이 목록은 사실과 어긋나지 않는다.
 * GET 목록, GET ?number=N 상세, POST 승인·반려 — Vercel 함수 12개 제한 때문에 한 파일에서 받는다.
 * 로컬 허브에서는 이 파일 대신 server/cliBridge.ts 의 같은 경로 중계가 쓰인다.
 */

const options = () => ({
  token: readGithubToken(),
  onError: (message: string) => console.error('[api/proposals]', message),
})

const send = (reply: Reply<unknown>) =>
  Response.json(reply.body, { status: reply.status, headers: { 'Cache-Control': 'no-store' } })

export async function GET(request: Request): Promise<Response> {
  const number = new URL(request.url, 'http://localhost').searchParams.get('number')
  // 읽기지만 GitHub 토큰을 쓴다 — 운영에서 계정 기능이 꺼지면 닫고, 다른 사이트가 부르지 못하게 한다
  const guard = await guardApi(request, { paid: true, ...(number === null ? {} : { rate: RATE_PROPOSAL_DETAIL }) })
  if (!guard.ok) return guard.response

  const viewer = { where: 'deploy' as const, account: guard.account }
  return send(
    number === null ? await proposalListReply(viewer, options()) : await proposalDetailReply(number, viewer, options()),
  )
}

export async function POST(request: Request): Promise<Response> {
  // 계정 기능이 꺼진 배포는 guardApi 가 통과시킨다 — 그 경우는 account 가 없어 decideProposalReply 가 403 으로 거부한다
  const guard = await guardApi(request, { paid: true, maxBytes: MAX_FORM_BYTES, user: { admin: true }, rate: RATE_REVIEW })
  if (!guard.ok) return guard.response

  return send(await decideProposalReply(guard.body, { where: 'deploy', account: guard.account }, options()))
}
