import type { Category, DocCommit, Subcategory, WikiDoc } from '../types'
import { knowledgeDocs } from './knowledgeDocs'

/**
 * 위키 문서 1단 메뉴.
 * 시스템 매뉴얼(ACS·CBS·Swing)은 프로모션 > 시스템 매뉴얼로 옮겨서, 여기(1단 메뉴)에는
 * 더 이상 '시스템'을 따로 두지 않는다 — `categoryShort`·`subcategories`에는 남겨 두어
 * CategoryId 타입과 과거 문서가 깨지지 않게 한다. 시스템 접속 주소·즐겨찾기는 별도로
 * /systems 화면(사이드바 '시스템 바로가기' 링크)에서 다룬다 — 이 위키 카테고리와는 다른 기능이다.
 * 처음 온 사람이 허브 쓰는 법부터 보도록 이용 안내를 맨 앞에 둔다.
 * `open` 카테고리는 문서가 0건이어도 들어가 첫 문서를 제안할 수 있다 — 편성은 베타 오픈 때 문서를 모은다.
 * 편성은 장르별 대메뉴(영화/시리즈·TV 방송)만 정해 두고, 그 아래 하위 메뉴(문서)는 담당자가 직접 채운다.
 */
export const categories: Category[] = [
  { id: 'guide', label: '이용 안내' },
  { id: 'promotion', label: '프로모션' },
  { id: 'programming', label: '편성', open: true },
]

export const categoryShort: Record<Category['id'], string> = {
  programming: '편성',
  promotion: '프로모션',
  system: '시스템',
  guide: '안내',
}

/**
 * 카테고리 아래 2단 메뉴. 여기 없는 카테고리(이용 안내)는 서브메뉴 없이 문서를 바로 나열한다.
 * 편성, 그리고 프로모션의 업무 프로세스는 아직 문서가 없는 빈 서브메뉴다 —
 * 자리만 먼저 잡아 두고 문서가 채워지면 그대로 나타난다.
 *
 * 프로모션 서브메뉴 앞 4단(시작하기~시스템 매뉴얼)은 비공개 참고 위키(ax-promotion-wiki)의
 * 목차를 따르고, 뒤 4단(배너 규격~운영 참고자료)은 옛 '규격·제약'·'참조' 2개 서브메뉴에
 * 섞여 있던 문서를 성격별로 다시 나눈 것이다.
 */
export const subcategories: Record<Category['id'], Subcategory[]> = {
  programming: [
    { id: 'movie-series', label: '영화/시리즈' },
    { id: 'tv', label: 'TV 방송' },
  ],
  promotion: [
    { id: 'start', label: '시작하기' },
    { id: 'policy', label: '정책' },
    { id: 'process', label: '업무 프로세스' },
    { id: 'system', label: '시스템 매뉴얼' },
    { id: 'banner-spec', label: '배너 규격' },
    { id: 'insight', label: '마케팅 인사이트' },
    { id: 'copy-guide', label: '카피 가이드' },
    { id: 'ops-reference', label: '운영 참고자료' },
    { id: 'mobile-btv', label: '모바일 B tv' },
  ],
  system: [],
  guide: [],
}

/** 사이드바 순서 — 카테고리 → 서브메뉴(소속 없는 '기타'는 맨 뒤). 서브메뉴 안은 프론트매터 order 순서를 그대로 둔다 */
export function docRank(d: Pick<WikiDoc, 'category' | 'subcategory'>): [number, number] {
  const cat = categories.findIndex((c) => c.id === d.category)
  const subs = subcategories[d.category] ?? []
  const sub = subs.findIndex((s) => s.id === d.subcategory)
  return [cat < 0 ? categories.length : cat, sub < 0 ? subs.length : sub]
}

/**
 * 지식/ 폴더의 마크다운이 곧 위키 문서다. 더미 데이터는 두지 않는다.
 * order 만으로 줄 세우면 이용 안내가 프로모션 사이에 끼어 목록과 사이드바 순서가 갈라진다 — 사이드바 순서로 다시 세운다(안정 정렬이라 같은 서브메뉴 안 순서는 유지).
 */
export const docs: WikiDoc[] = [...knowledgeDocs].sort((a, b) => {
  const [aCat, aSub] = docRank(a)
  const [bCat, bSub] = docRank(b)
  return aCat - bCat || aSub - bSub
})

/** 문서별 수정 이력. 비어 있으면 WikiDoc 화면이 '문서 등록' 한 줄로 대체한다. */
export const docCommits: Record<string, DocCommit[]> = {}
