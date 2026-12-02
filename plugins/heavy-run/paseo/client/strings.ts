import { defineTranslations } from '@getpaseo/plugin/client'

const en = {
  headline: {
    nodeDown: 'Node not answering — everything runs on this Mac',
    nodeIdle: '{{waiting}} waiting, {{free}} node slots free',
    busy: '{{waiting}} waiting · oldest {{oldest}}',
    calm: '{{running}} running, none waiting',
    idle: 'Idle',
  },
  why: {
    nodeIdle: 'Only a whole check written as one command (type check, lint, a test run) can go to the node. Scripts and chained commands stay on this Mac.',
    slotsMac: 'A small check takes 1 slot; a whole test run or type check takes 3.',
    slotsNode: 'Only big checks go here, one slot each.',
    over: 'The cores have {{x}}× more work than they can run at once.',
    queue: 'First come, first served. A big check takes whichever frees first: 3 slots on this Mac or 1 on the node.',
    timeline: 'Dotted: waiting for a slot. Bar: running.',
  },
  fact: { median: 'Typical wait {{d}}', node: '{{pct}}% on node', last: 'last hour' },
  machine: { mac: 'This Mac', node: 'Node ({{host}})', free: 'Room', busy: 'Busy', over: 'Overloaded', down: 'Down' },
  slots: { used: '{{used}}/{{total}} slots', empty: 'Free slot' },
  cpu: { title: 'CPU', mem: 'Memory free', tip: '{{ago}} ago · {{pct}}%', tenAgo: '−10 min', now: 'now', collecting: 'Collecting…' },
  queue: { title: 'Queue', empty: 'Nothing waiting', more: '+{{n}} more' },
  timeline: { title: 'Last 15 minutes', ago15: '−15', ago10: '−10', ago5: '−5', now: 'now', waited: 'Waited', failed: 'Failed', empty: 'No runs' },
  kind: { check: 'Type check', test: 'Tests', lint: 'Lint', git: 'Commit · push', other: 'Other' },
  tip: {
    here: 'this Mac', on: '{{host}}',
    waited: 'waited {{d}}', ran: 'ran {{d}}', running: 'running {{d}}', waiting: 'waiting {{d}}',
    ok: 'Passed', failed: 'Failed · exit {{code}}', slots: '{{n}} slots',
  },
  d: { sec: '{{n}}s', min: '{{n}}m', hour: '{{n}}h' },
  error: 'Could not read heavy-run: {{msg}}',
  loading: 'Loading…',
}

const ko: typeof en = {
  headline: {
    nodeDown: '노트북 응답 없음 — 모든 검사가 이 맥에서 돌아요',
    nodeIdle: '{{waiting}}건 대기 중, 노트북 {{free}}자리 비어 있음',
    busy: '{{waiting}}건 대기 중 · 가장 오래 {{oldest}}',
    calm: '{{running}}건 실행 중, 대기 없음',
    idle: '쉬는 중',
  },
  why: {
    nodeIdle: '노트북에는 명령 하나로 된 큰 검사(타입 검사, 린트, 테스트 실행)만 가요. 스크립트나 여러 명령을 이은 실행은 이 맥에 남아요.',
    slotsMac: '작은 검사는 1칸, 전체 테스트나 타입 검사 같은 큰 검사는 3칸을 써요.',
    slotsNode: '큰 검사만 오고, 검사 하나가 한 자리를 써요.',
    over: '코어가 한 번에 처리할 수 있는 양의 {{x}}배가 몰려 있어요.',
    queue: '먼저 온 순서대로 들어가요. 큰 검사는 맥 3칸과 노트북 1자리 중 먼저 나는 쪽으로 가요.',
    timeline: '점선은 자리를 기다린 시간, 막대는 실행한 시간이에요.',
  },
  fact: { median: '평소 대기 {{d}}', node: '노트북 처리 {{pct}}%', last: '최근 1시간' },
  machine: { mac: '이 맥', node: '노트북 ({{host}})', free: '여유', busy: '바쁨', over: '과부하', down: '응답 없음' },
  slots: { used: '{{total}}칸 중 {{used}}칸', empty: '빈 자리' },
  cpu: { title: 'CPU', mem: '메모리 여유', tip: '{{ago}} 전 · {{pct}}%', tenAgo: '10분 전', now: '지금', collecting: '기록 중…' },
  queue: { title: '대기열', empty: '기다리는 검사 없음', more: '외 {{n}}건' },
  timeline: { title: '최근 15분', ago15: '15분 전', ago10: '10분', ago5: '5분', now: '지금', waited: '대기', failed: '실패', empty: '실행 없음' },
  kind: { check: '타입 검사', test: '테스트', lint: '린트', git: '커밋·푸시', other: '기타' },
  tip: {
    here: '이 맥', on: '{{host}}',
    waited: '{{d}} 대기', ran: '{{d}} 실행', running: '{{d}}째 실행 중', waiting: '{{d}}째 대기 중',
    ok: '통과', failed: '실패 · 종료 코드 {{code}}', slots: '{{n}}칸',
  },
  d: { sec: '{{n}}초', min: '{{n}}분', hour: '{{n}}시간' },
  error: 'heavy-run 상태를 읽지 못했어요: {{msg}}',
  loading: '불러오는 중…',
}

export const strings = defineTranslations({ resources: { en, ko } })
