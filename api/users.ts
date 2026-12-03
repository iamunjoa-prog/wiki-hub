import {
  approveSignup,
  getAccount,
  hashPassword,
  isValidLoginId,
  listAccounts,
  MAX_REAL_NAME,
  MAX_REJECT_REASON,
  normalizeLoginId,
  rejectSignup,
  reusableAt,
  saveAccount,
  tempPassword,
  toPublic,
  type Account,
  type AccountRole,
} from '../server/accounts.js'
import { readHubTeams } from '../server/env.js'
import { guardApi } from '../server/guard.js'
import { MAX_FORM_BYTES } from '../server/knowledge.js'

/**
 * 계정 관리(관리자 전용) — GET 목록, POST 발급, PATCH 권한·중지·비밀번호 초기화·가입 신청 승인·반려.
 * 발급·초기화한 임시 비밀번호는 응답으로 한 번만 돌려준다. 저장소에는 해시만 남는다.
 */

const error = (status: number, message: string) => Response.json({ error: message }, { status })
const fail = (status: number, code: string, message: string) => Response.json({ error: message, code }, { status })

const readRole = (raw: unknown): AccountRole | null => (raw === 'admin' || raw === 'member' ? raw : null)

/** 관리자만, 같은 출처만 — 쓰기(POST·PATCH)는 JSON 본문을 상한까지 읽어 함께 돌려준다 */
const guard = (request: Request) => guardApi(request, { user: { admin: true }, maxBytes: MAX_FORM_BYTES })

const readBody = (body: unknown): Record<string, unknown> | null =>
  body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null

export async function GET(request: Request): Promise<Response> {
  const auth = await guard(request)
  if (!auth.ok) return auth.response
  if (!auth.account) return error(404, '계정 기능이 꺼져 있습니다')
  // 대기·반려 계정도 함께 — 화면이 approval 칸으로 가입 신청 묶음을 가른다. teams 는 직접 발급 폼의 팀 고르기용
  return Response.json({ users: (await listAccounts()).map(toPublic), teams: readHubTeams() })
}

export async function POST(request: Request): Promise<Response> {
  const auth = await guard(request)
  if (!auth.ok) return auth.response
  if (!auth.account) return error(404, '계정 기능이 꺼져 있습니다')
  const body = readBody(auth.body)
  if (!body) return error(400, '요청 형식이 올바르지 않습니다')

  const loginId = normalizeLoginId(body.loginId)
  const name = String(body.name ?? '').trim()
  const team = String(body.team ?? '').trim()
  const role = readRole(body.role) ?? 'member'
  const realName = String(body.realName ?? '').trim()
  if (!isValidLoginId(loginId)) return error(400, '아이디는 영문 소문자·숫자·._- 로 3~32자여야 합니다')
  if (!name) return error(400, '이름을 입력해 주세요')
  if (realName.length > MAX_REAL_NAME) return error(400, `실명은 ${MAX_REAL_NAME}자 안으로 입력해 주세요`)
  if (await getAccount(loginId)) return error(409, '이미 있는 아이디입니다')

  const password = tempPassword()
  const account: Account = {
    loginId,
    name,
    team,
    role,
    passwordHash: await hashPassword(password),
    mustChangePassword: true,
    disabled: false,
    createdAt: new Date().toISOString(),
    ...(realName ? { realName } : {}),
  }
  await saveAccount(account)
  return Response.json({ user: toPublic(account), tempPassword: password })
}

export async function PATCH(request: Request): Promise<Response> {
  const auth = await guard(request)
  if (!auth.ok) return auth.response
  if (!auth.account) return error(404, '계정 기능이 꺼져 있습니다')
  const body = readBody(auth.body)
  if (!body) return error(400, '요청 형식이 올바르지 않습니다')

  const target = await getAccount(normalizeLoginId(body.loginId))
  if (!target) return error(404, '없는 계정입니다')

  if (body.decision !== undefined) return decide(target, auth.account, body)
  // 대기·반려 계정은 승인·반려 말고는 바꾸지 않는다 — 중지·초기화·권한으로 승인을 건너뛰지 못하게
  if (target.approval) return fail(409, 'not-approved', '승인 전 계정입니다. 먼저 가입 신청을 승인하거나 반려해 주세요')

  const self = target.loginId === auth.account.loginId
  const role = body.role === undefined ? target.role : readRole(body.role)
  if (!role) return error(400, '권한 값이 올바르지 않습니다')
  const disabled = typeof body.disabled === 'boolean' ? body.disabled : target.disabled
  // 자기 자신을 중지하거나 관리자에서 내리면 관리자가 아무도 없을 수 있다
  if (self && (disabled || role !== 'admin')) return error(400, '내 계정의 관리자 권한·사용 상태는 바꿀 수 없습니다')

  const team = typeof body.team === 'string' ? body.team.trim() : target.team
  const updated: Account = {
    ...target,
    // 가입 신청으로 만든 계정(실명 있음)은 공개 이름을 팀 이름으로 맞춘다 — 실명이 PR 에 나가지 않게
    name: target.realName ? team || target.name : typeof body.name === 'string' && body.name.trim() ? body.name.trim() : target.name,
    team,
    role,
    disabled,
  }
  if (typeof body.realName === 'string') {
    const realName = body.realName.trim()
    if (realName.length > MAX_REAL_NAME) return error(400, `실명은 ${MAX_REAL_NAME}자 안으로 입력해 주세요`)
    if (realName) updated.realName = realName
    else delete updated.realName
  }
  let password: string | undefined
  if (body.resetPassword === true) {
    password = tempPassword()
    updated.passwordHash = await hashPassword(password)
    updated.mustChangePassword = true
  }
  await saveAccount(updated)
  return Response.json({ user: toPublic(updated), ...(password ? { tempPassword: password } : {}) })
}

/** 가입 신청 승인·반려 — 승인은 항상 실무자로, 반려 사유는 신청한 사람에게 보인다 */
async function decide(target: Account, admin: Account, body: Record<string, unknown>): Promise<Response> {
  if (target.approval !== 'pending') return fail(409, 'not-pending', '처리를 기다리는 가입 신청이 아닙니다. 목록을 새로고침해 주세요')
  if (body.decision === 'approve') return Response.json({ user: toPublic(await approveSignup(target, admin.loginId)) })
  if (body.decision !== 'reject') return error(400, '처리 값이 올바르지 않습니다')

  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (reason.length > MAX_REJECT_REASON) return fail(400, 'reason-long', `반려 사유는 ${MAX_REJECT_REASON}자 안으로 적어 주세요`)
  const updated = await rejectSignup(target, admin.loginId, reason)
  return Response.json({ user: toPublic(updated), reusableAt: reusableAt(updated) ?? null })
}
