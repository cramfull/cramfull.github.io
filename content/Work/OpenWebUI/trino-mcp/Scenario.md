---
title: AKKO Trino MCP 데이터 처리 시나리오 보고서
date: 2026-12-29
tags:
  - trino
  - mcp
  - open-webui
---

> 작성일: 2026-12-29 · 대상: `AKKO-p/akko-mcp-trino` v0.11.1
> 테이블명, 질의, 수치는 모두 가상 예시이며, 코드와 문서 검토를 바탕으로 작성함 (실환경 실행 검증 전)

## 1. 요약

- 사용자의 자연어 질의는 Open WebUI의 LLM이 Tool 호출과 SQL로 바꾸며, 이후 구간에는 Tool 호출과 SQL만 전달됨
- **조회**는 읽기 전용 인스턴스, **추가·수정·삭제**는 쓰기 인스턴스로 분리함
- 쓰기에는 실행 전 미리보기와 사용자 승인이 필요하며, 승인 기능은 AKKO에 없어 별도 구현해야 함
- 최종 권한 판단은 Trino가 수행함

## 2. 구성 요소와 역할

| 구성 요소 | 역할 |
|---|---|
| Open WebUI (LLM) | 질의 해석, Tool 선택, SQL 작성, 답변 정리, 쓰기 승인 화면 |
| Router MCP | 사용자 검증, role 확인, 읽기·쓰기 인스턴스 선택 |
| Trino MCP (AKKO) | 라우터 경유 검증, 읽기 SQL 검사(읽기 인스턴스), 행 수·시간 제한, 감사 로그 |
| Trino | 사용자 권한 확인, Iceberg 테이블 조회·변경 |

## 3. 케이스 1: 데이터 조회

**질의 예시**: "어제 주문을 상태별로 몇 건인지 알려줘"

### 3.1 처리 흐름

```mermaid
sequenceDiagram
    actor U as 사용자
    participant W as Open WebUI (LLM)
    participant R as Router MCP
    participant A as AKKO (읽기 전용)
    participant T as Trino
    U->>W: 자연어 질의
    loop 테이블 검색, 구조 확인, SQL 검증, 실행
        W->>R: Tool 호출 + 사용자 토큰
        R->>R: 사용자 검증, reader role 확인
        R->>A: Tool 호출 + 사용자 신원
        A->>A: 라우터 경유 확인, 읽기 SQL 검사
        A->>T: SQL (사용자 신원)
        T->>T: 권한 확인, 실행
        T-->>A: 결과 행
        A-->>R: 제한이 적용된 결과
        R-->>W: 결과
    end
    W-->>U: 문장과 표로 답변
```

### 3.2 Tool 호출 순서

| 순서 | Tool | 목적 |
|---|---|---|
| 1 | `search_columns` | 관련 테이블 찾기 |
| 2 | `describe_table` | 컬럼과 타입 확인 |
| 3 | `explain_query` | 실행 없이 문법과 권한 확인 |
| 4 | `execute_query` | 실제 조회 |

### 3.3 실행 SQL 예시

```sql
SELECT status, count(*) AS cnt
FROM lake.sales.orders
WHERE order_ts >= TIMESTAMP '2026-12-28 00:00:00'
  AND order_ts <  TIMESTAMP '2026-12-29 00:00:00'
GROUP BY status
```

**답변 예시**: "어제(12/28) 주문은 완료 1,240건, 취소 35건, 대기 12건입니다."

### 3.4 예외 처리

| 상황 | 처리 위치 | 결과 |
|---|---|---|
| role 없음 | Router MCP | 요청 거부 |
| 읽기 인스턴스에 쓰기 SQL 요청 | AKKO | 요청 거부 |
| 테이블 권한 없음 | Trino | 거부 후 오류 전달 |
| 결과가 행 수 상한(기본 100행) 초과 | AKKO | 잘린 결과와 `truncated` 표시 반환 |

## 4. 케이스 2~4: 데이터 추가·수정·삭제

### 4.1 처리 흐름

```mermaid
sequenceDiagram
    actor U as 사용자
    participant W as Open WebUI (LLM)
    participant R as Router MCP
    participant A as AKKO (쓰기)
    participant T as Trino
    U->>W: 추가, 수정, 삭제 요청
    W->>R: 대상 조회 (SELECT)
    R->>R: 사용자 검증, writer role 확인
    R->>A: 대상 조회
    A->>T: SELECT
    T-->>W: 대상 행과 건수 (AKKO, Router 경유)
    W-->>U: 실행할 SQL과 대상 건수 표시
    alt 승인
        U->>W: 승인
        W->>R: execute_query (쓰기 SQL)
        R->>R: role 재확인, WHERE 유무 검사
        R->>A: 쓰기 SQL + 사용자 신원
        A->>T: INSERT, UPDATE, DELETE
        T->>T: 쓰기 권한 확인, 실행
        T-->>W: 실행 결과 (AKKO, Router 경유)
        W->>T: 재조회로 반영 확인 (Router, AKKO 경유)
        T-->>W: 변경된 데이터
        W-->>U: 완료 안내
    else 거절
        U->>W: 거절
        W-->>U: 변경 없이 종료
    end
```

### 4.2 케이스별 내용

| 케이스 | 질의 예시 | 승인 전 미리보기 | 필요한 Trino 권한 |
|---|---|---|---|
| 2. 추가 | "주문 1001 메모에 '재배송' 추가해줘" | 같은 메모가 이미 있는지 조회 | SELECT, INSERT |
| 3. 수정 | "주문 1001을 취소로 바꿔줘" | 현재 상태와 대상 건수 | SELECT, UPDATE |
| 4. 삭제 | "테스트 주문 지워줘" | 삭제될 행과 건수 | SELECT, DELETE |

### 4.3 실행 SQL 예시

```sql
-- 케이스 2: 추가
INSERT INTO lake.sales.order_memo (order_id, memo) VALUES (1001, '재배송')

-- 케이스 3: 수정
UPDATE lake.sales.orders SET status = 'CANCELLED' WHERE order_id = 1001

-- 케이스 4: 삭제
DELETE FROM lake.sales.orders WHERE is_test = true
```

AKKO는 호출 1번에 SQL 1문장만 실행하므로 각각 따로 호출함

## 5. 조회와 쓰기 비교

| 항목 | 케이스 1 (조회) | 케이스 2~4 (추가·수정·삭제) |
|---|---|---|
| AKKO 설정 | `TRINO_READ_ONLY=true` (기본값) | `TRINO_READ_ONLY=false` |
| 필요한 role | `reader` | `writer` |
| 사전 검증 | `explain_query` | 불가 (읽기 SQL만 지원), SELECT 미리보기로 대체 |
| 사용자 승인 | 불필요 | 필수 |
| 실행 후 확인 | 불필요 | 재조회 |

## 6. 쓰기 적용 시 고려 사항

1. **승인 기능 구현**: Open WebUI 또는 Router MCP에 만들어야 함
2. **작업별 권한 구분**: AKKO에서는 모든 쓰기가 `execute_query` 하나로 실행되므로, 추가만 허용하는 식의 구분은 Trino 권한으로 처리함
3. **DDL 차단**: 쓰기 모드에서는 DROP, ALTER도 AKKO가 막지 않으므로 Trino 권한으로 제한함
4. **WHERE 검사**: 조건 없는 수정·삭제는 Router MCP에서 거부하도록 구현을 권장함
5. **시간 초과 대응**: 바로 재시도하지 않고 반영 여부를 먼저 조회함 (추가는 중복 저장 위험)

## 7. 결론 및 제안

- **1단계**: 읽기 전용 인스턴스로 케이스 1을 먼저 적용하고 답변 정확도를 확인함
- **2단계**: 승인 기능과 Trino 쓰기 권한을 준비한 뒤, 지정한 스키마에서 케이스 2(추가)를 시험함
- **3단계**: 케이스 3·4(수정·삭제)는 시험 결과를 확인한 뒤 `writer`에게만 엶
