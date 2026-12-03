# Today B tv 편성 화면 — 정책·개수 안내 삭제, 빈 셀 건너뛰기

## 문제

- 편성·마케팅 실무자가 Today B tv 편성 화면(`/btv` 계열, `src/pages/BtvSchedule.tsx`)에서 "정책 최대 N · 현재 N", "매스 기준 N개" 같은 숫자를 본다. 그런데 고객마다 실제로 보이는 개수가 달라서 이 숫자를 정답으로 오해한다.
- 구글 시트에 빈 셀이 섞이면 위키가 그 칸을 '빈 자리'로 보여 준다(예: 오늘 기준 콘텐츠 8번). 실무자는 실제로 비어 있지 않은 자리를 비어 있다고 오해하고, 채팅 어시스턴트도 "8번은 비어 있다", "남은 자리 N" 이라고 답한다.
- 타겟 배너와 매스 배너를 카드와 타임라인 막대에서 한눈에 구분하기 어렵다.

## 현재 상태 (코드 기준, 캡처는 받지 못함)

- `src/lib/scheduleLive.ts` — `BtvLiveDay.pre/lib/post` 는 `(SlotText | null)[]` 이고, 중간 빈칸을 null 로 둬서 자리를 지킨다. `SLOT_LIMIT {pre:5, lib:10, post:5}`, `BtvLive.limits`, `zoneFill()`(filled/limit/free/over/gaps)는 화면과 채팅이 함께 쓴다.
- `server/scheduleSource.ts` — 빈 칸은 null로 바뀐다(L291-292). `trimTail` 은 뒤쪽 null만 잘라 낸다(L233). `limits: { ...SLOT_LIMIT }` 를 내려 준다(L479). 빅배너(L359)도 같은 `trimTail` 을 쓴다.
- `server/scheduleDigest.ts` — `(빈칸)` 표기(L88, L134), "정책 최대 / 정책 초과 / 남은 자리 / 빈 순번"(L97-100), 안내문(L119), `SCHEDULE_RULES` 의 "(빈칸) 순번은 비어 있다고 말한다"(L159)와 "빈 슬롯·빈 자리" 규칙(L160)이 있다. 로컬은 `server/gemini.ts`·`server/cliBridge.ts` 경유로, 배포는 `api/schedule.ts` 로 같은 모듈을 쓴다.
- `src/lib/btvRail.ts` — `slotsOf` 는 null을 남긴 채 순번을 i+1로 매긴다(L18-20). 매스 집계는 L127-140에 있다.
- `src/pages/BtvSchedule.tsx` — 상단 "콘텐츠 앞 5 · 콘텐츠 10 · 콘텐츠 뒤 5 노출 정책"(L131), 날짜 목록 캡션 "막대 = 전체 편성 · 숫자 = 매스 기준"과 날짜별 숫자(L213, L232), 레일 머리 "타겟 N건을 뺀 매스 기준 N개"(L259), `btv-counts` 블록과 '매스 기준 노출'(L264-276), 구간 머리 "정책 최대 N · 현재 N (초과 N)"(L305-307). 타겟 카드에는 "매스 미노출" 표시만 있다(L31). 타임라인 타겟 막대는 빗금으로 그린다(L260 안내).

## 이번 범위

1. 위 화면 문구·숫자를 모두 삭제한다. 대상은 정책 문구, 날짜별 매스 숫자와 캡션, 레일 머리의 매스 개수, `btv-counts` 블록, 구간 머리의 정책/현재/초과다.
2. 타겟과 매스를 카드와 타임라인 막대에서 색과 라벨로 구분한다. 색만 쓰지 않고 "타겟" 배지 같은 글자 라벨을 함께 둔다.
3. 시트 빈 셀은 파싱 단계에서 건너뛰고 순번을 당긴다. 계약은 `BtvLiveDay.pre/lib/post: SlotText[]` 로 바꾸고 null을 없앤다.
4. 채팅 발췌와 규칙에서 `(빈칸)`, 정책 최대, 정책 초과, 남은 자리, 빈 순번을 제거한다. 빈 슬롯을 물으면 "시트에 편성된 배너만 안내한다"는 취지로 답하게 바꾼다.

## 범위 밖

- 빅배너(`bigbanner`) 파싱·화면·발췌: 지시에서 제외했다. `trimTail` 과 빅배너의 null 처리는 그대로 둔다.
- 노출 정책 수치 자체를 위키 문서에서 고치는 일: 화면 안내만 지운다. 문서 정리가 필요하면 ops가 따로 맡는다.
- 고객별 실제 노출 개수 계산: 데이터가 없다.
- 시트 원본 정리: 위키 밖의 일이다.

## 수용 기준

1. BtvSchedule 화면(날짜 하루 보기와 기간 타임라인 모두)에서 "정책", "매스 기준", "최대", "초과", "빈 순번" 문자열이 보이지 않는다. 확인은 `grep -n "정책\|매스 기준\|빈 순번" src/pages/BtvSchedule.tsx` 결과 0건으로 한다.
2. `btv-counts` 블록과 날짜 목록의 숫자, "막대 = 전체 편성 · 숫자 = 매스 기준" 캡션이 DOM에 없다.
3. 시트 한 구간이 `A, (빈칸), B` 이면 API 응답은 `["A","B"]` 이고 화면 순번은 1·2다. 응답 JSON에서 BtvLiveDay 구간 배열에 null이 0건이다.
4. 오늘 기준 콘텐츠 구간에서 이전에 8번으로 비던 자리가 화면에 없고, 9번이던 배너가 8번으로 표시된다.
5. 채팅 발췌 텍스트(`scheduleDigest` 출력)에 `(빈칸)`, "정책 최대", "남은 자리", "빈 순번", "정책 초과"가 0건이다. `SCHEDULE_RULES` 에도 빈 슬롯과 빈칸 규칙이 없다.
6. 채팅에서 "오늘 콘텐츠 8번 뭐야?"라고 물으면 화면의 8번과 같은 배너로 답한다(로컬 vite 중계에서 확인).
7. 타겟 배너는 카드와 타임라인 막대 모두에서 매스와 다른 색(또는 빗금)을 쓰고 "타겟" 글자 라벨이 붙는다. 색을 빼고 봐도 라벨로 구분된다.
8. 빅배너 화면과 응답은 변경 전과 같다(null 처리 포함).
9. `npm run build` 가 통과한다.

## 담당 분배와 파일 소유

| 담당 | 소유 파일(이 파일만 수정) | 할 일 |
| --- | --- | --- |
| dev-server | `src/lib/scheduleLive.ts`, `server/scheduleSource.ts`, `server/scheduleDigest.ts`, (필요 시) `api/schedule.ts` | 계약을 `SlotText[]` 로 바꾸고 Btv 구간의 빈 셀을 건너뛴다. 빅배너는 유지한다. 발췌와 규칙에서 정책·빈자리 표기를 제거한다. |
| dev-front | `src/pages/BtvSchedule.tsx`, `src/lib/btvRail.ts`, `src/styles.css` | 문구·숫자·`btv-counts` 를 삭제한다. `slotsOf` 와 매스 집계에서 null을 정리한다. 타겟/매스 구분 스타일을 넣는다. |
| chatbot-planner | (수정 없음, 검토만) | dev-server가 바꾼 `SCHEDULE_RULES` 문구를 대화 규약 관점에서 검토한다(선택). |

**병렬 진행 조건 (파일은 겹치지 않지만 타입 의존은 있다)**

- dev-front는 `scheduleLive.ts` 의 `SLOT_LIMIT`, `zoneFill`, `limits` 를 import한다. dev-server가 이 이름들을 바로 지우면 front 브랜치가 합쳐지기 전까지 빌드가 깨진다.
- 기본안은 다음과 같다. dev-server는 이번에 `SLOT_LIMIT`, `zoneFill`, `BtvLive.limits` 를 **지우지 않고 `@deprecated` 표시만** 한다. 서버 쪽 사용처만 걷어 낸다. 타입이 `(SlotText|null)[]` 에서 `SlotText[]` 로 좁아지면 front의 기존 null 처리 코드는 그대로 컴파일된다.
- 합치는 순서는 dev-server → dev-front다. 두 작업이 다 합쳐진 뒤 `npm run build` 를 한 번 더 돌린다. 남은 deprecated export 삭제는 후속 작은 작업(dev-server)으로 한다.
- `src/components/ScheduleSource.tsx`, `src/lib/scheduleApi.ts`, `src/lib/bigBannerRail.ts`, `src/pages/BigBannerSchedule.tsx` 는 이번에 아무도 수정하지 않는다. 빌드 확인만 한다.

## 열린 질문

1. 타겟/매스 구분 방식을 정해야 한다. 색(타겟=강조색) + "타겟" 배지 + 막대 빗금 유지를 기본으로 제안한다. 이와 다른 디자인 기준이 있는지 확인이 필요하다.
2. 빈 슬롯을 묻는 채팅 질문에 어떻게 답할지 정해야 한다. 후보는 (a) "개수는 고객마다 달라 안내하지 않는다"고 말하기, (b) 편성된 배너 목록만 보여 주기다. 기본은 (a) 한 줄에 (b)를 더하는 방식이다.
3. 타겟 카드의 "매스 미노출" 라벨을 남길지 정해야 한다. 개수 안내는 아니라서 기본은 유지다.
