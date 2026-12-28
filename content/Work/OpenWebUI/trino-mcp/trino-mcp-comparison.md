---
title: "Trino MCP 서버 비교: alaturqua vs AKKO"
date: 2026-12-29
tags:
  - trino
  - mcp
  - open-webui
---

> 조사 기준일: 2026-12-28 · 대상: `alaturqua/mcp-trino-python` v0.8.2, `AKKO-p/akko-mcp-trino` v0.11.1
> 두 저장소의 코드와 문서를 직접 확인해서 작성했습니다.

## 1. 결론

- **사용자 질의용으로는 AKKO**를 권장합니다. 라우터 MCP 구조에서 필요한 행 수·크기 제한, 사용자 검증, 라우터 경유 검증이 대부분 **설정만으로** 됩니다.
- **Iceberg 운영용으로는 alaturqua**를 권장합니다. DDL, 메타데이터, 유지보수(compaction, 스냅샷 만료) 도구가 강합니다. 다만 인증과 결과 제한 기능이 없어서 **관리자 전용**으로 라우터 뒤에 두는 것이 적절합니다.
- 두 서버 모두 **Apache-2.0** 라이선스라서 상업적 이용, 수정, 재배포가 가능합니다.

### 검토한 아키텍처

```
사용자 → Open WebUI → Router MCP → Trino MCP → Trino (Iceberg)
```

| 구성 요소 | 역할 |
|---|---|
| Router MCP | 사용자 검증, 권한(role) 판정, 행 수·크기 1차 제한, Trino MCP용 키 부여 |
| Trino MCP | 라우터 경유 여부 검증, 스키마 파악, 쿼리 실행, 2차 제한 |
| Trino | 최종 권한 판단 |

---

## 2. 개요

| 항목 | alaturqua | AKKO |
|---|---|---|
| 언어 | Python 3.12+ (FastMCP 4.2) | Python 3.12–3.13 (공식 MCP SDK, sqlglot) |
| 라이선스 | Apache-2.0 | Apache-2.0 (NOTICE 파일 있음) |
| 마지막 커밋 | 2026-11-26 | 2026-12-25 |
| 규모 | 약 500줄, ⭐25, 메인테이너 1명 | 약 13,600줄, ⭐11, 테스트 커버리지 100% |
| 설계 방향 | 탐색과 Iceberg 운영 (쓰기 포함) | 읽기 전용, 사용자별 권한, 감사 |
| MCP 전송 방식 | stdio, Streamable HTTP, SSE | stdio, Streamable HTTP(기본), SSE |
| 메트릭·감사 | 없음 | Prometheus 메트릭, JSON 감사 로그 |
| 배포 | Docker | Docker, Helm 차트 |

> GitHub 스타 2위인 Dataring-engineering/mcp-server-trino(⭐18)는 도구가 1개뿐이고 2025-04 이후 업데이트가 없어 비교에서 뺐습니다.

---

## 3. Tool 목록

### alaturqua (Tool 22개, Prompt 2개)

| 분류 | Tool | 용도 |
|---|---|---|
| 탐색 | `show_catalogs`, `show_schemas`, `show_tables` | 카탈로그, 스키마, 테이블 목록 |
| | `show_catalog_tree` | 전체 트리 (대규모 환경에서는 느림) |
| 구조 | `describe_table` | 컬럼명, 타입, 코멘트 |
| | `show_create_table`, `show_create_view` | DDL 전문 (파티션, 포맷, location) |
| | `show_stats` | 행 수, NDV, null 비율, min/max |
| 쿼리 | `execute_query` | SQL 실행 |
| | `show_query_history` | 클러스터의 최근 쿼리 이력 |
| Iceberg 메타데이터 | `show_table_properties`, `show_table_history`, `show_snapshots`, `show_metadata_log_entries`, `show_manifests`, `show_entries`, `show_partitions`, `show_files`, `show_refs` | 속성, 이력, 스냅샷, 파일, 파티션, 브랜치·태그 |
| Iceberg 유지보수 (쓰기) | `optimize`, `optimize_manifests`, `expire_snapshots` | 파일 병합, manifest 정리, 스냅샷 만료 |
| Prompt | `explore_data`, `maintain_iceberg` | 대화 시작용 템플릿 |

### AKKO (Tool 9개)

| 분류 | Tool | 용도 |
|---|---|---|
| 탐색 | `list_catalogs`, `list_schemas`, `list_tables` | 목록 조회 (페이징) |
| | `search_columns` | 키워드로 테이블과 컬럼 검색 |
| 구조 | `describe_schema` | 스키마 안 테이블들을 한 번에 설명 |
| | `describe_table` | 컬럼, 타입, 코멘트, 샘플 행(0~20개) |
| 분석 | `profile_table` | 컬럼별 분포 (min/max, null 수, 고유값 수) |
| 쿼리 | `explain_query` | 실행 없이 문법과 권한만 검증 |
| | `execute_query` | SQL 실행 (행 수, 크기, 시간 상한 적용) |

---

## 4. 쿼리 생성 전 스키마 파악

AI가 쿼리를 만들기 전에 테이블의 파티션, 컬럼, 타입을 파악할 수 있는지를 비교했습니다.

> **주의**: Iceberg 테이블은 `DESCRIBE` 결과에 파티션 정보가 나오지 않습니다. `day(ts)` 같은 hidden partition 스펙을 알려면 `SHOW CREATE TABLE`이 필요합니다.

| AI가 알아야 할 정보 | alaturqua | AKKO |
|---|---|---|
| 컬럼명, 타입, 코멘트 | ✅ `describe_table` | ✅ `describe_table`, `describe_schema` |
| Iceberg 파티션 스펙 | ✅ `show_create_table` | ⚠️ `SHOW CREATE`를 켜야 함 |
| 파티션 값과 분포 | ✅ `show_partitions` | ⚠️ `"t$partitions"` 직접 조회 (검증 필요) |
| 포맷, location, 정렬 키 | ✅ `show_create_table` | ⚠️ `SHOW CREATE`를 켜야 함 |
| 통계 (행 수, NDV) | ✅ `show_stats` | ⚠️ `SHOW STATS`를 켜거나 `profile_table` 사용 |
| 실제 값의 모양 (코드값, 포맷) | ⚠️ SELECT로 직접 조회 | ✅ `sample_rows`, `profile_table` |
| 질문에 맞는 테이블 찾기 | ⚠️ 전체 트리를 나열 | ✅ `search_columns` |
| 업무 설명 (용어, 소유자) | ❌ | ✅ 데이터 카탈로그 연동 |
| 쿼리 사전 검증 | ⚠️ EXPLAIN 직접 실행 | ✅ `explain_query` |
| 키 (PK/FK) | ❌ Trino에 제약조건 메타데이터가 없음 | ❌ 같음 |
| 권한 (GRANT, ROLE) | ⚠️ `SHOW GRANTS` 직접 실행 | ⚠️ `SHOW GRANTS`, `SHOW ROLES`를 켜야 함 |

AKKO에는 다음 설정을 권장합니다.

```bash
MCP_EXTRA_READ_COMMANDS=SHOW CREATE,SHOW STATS,EXPLAIN
```

---

## 5. 라우터 구조 요구사항

| 요구사항 | alaturqua | AKKO |
|---|---|---|
| 행 수 제한 | ❌ 없음 | ✅ `TRINO_MAX_ROWS` (기본 100, 호출별로 더 낮출 수 있음) |
| 응답 크기 제한 | ❌ 없음 | ✅ `MCP_MAX_RESULT_BYTES`, `MCP_MAX_CELL_CHARS` |
| 시간 제한 | ❌ 없음 | ✅ 쿼리 60초, 호출 120초 |
| 요청 빈도·동시성 제한 | ❌ 없음 | ✅ 사용자별 rate limit, 동시 실행 수 제한 |
| 사용자 검증 | ❌ 인증 없음 | ✅ OIDC JWT 검증 |
| 라우터 경유 요청만 허용 | ⚠️ 직접 구현 (FastMCP auth 또는 middleware) | ✅ `token-policy` 모듈로 라우터 client만 허용 |
| 사용자 신원을 Trino까지 전달 | ❌ 서비스 계정 하나로 모든 쿼리 실행 | ✅ 사용자 본인 권한으로 쿼리 |
| 감사 로그 | ❌ 없음 | ✅ 호출 1건당 1줄 |

> **alaturqua의 행 수 제한 문제**: 서버가 결과를 `fetchall()`로 전부 가져옵니다. 그래서 라우터에서 응답을 잘라도 서버 메모리와 Trino 부하는 줄지 않습니다. 라우터에서 SQL에 `LIMIT`을 붙이거나, fork해서 `fetchmany(N)`으로 바꿔야 합니다.

---

## 6. 사용자 권한 (조회 전용 / 읽기·쓰기)

권한은 세 겹으로 나눠 적용하는 것을 권장합니다.

| 층 | 역할 |
|---|---|
| Router MCP | role에 따라 사용할 Trino MCP 인스턴스와 Tool을 결정 (예: `reader`는 읽기 전용 인스턴스만) |
| Trino MCP | 인스턴스를 `TRINO_READ_ONLY=true`와 `false` 두 개로 분리해 운영 |
| Trino | 테이블, 컬럼, 행 단위 권한을 최종 결정 |

- **AKKO**는 사용자 본인 신원으로 쿼리하므로 Trino의 사용자별 권한 규칙이 그대로 적용됩니다.
- **alaturqua**는 서비스 계정 하나로 쿼리하므로, 인스턴스마다 계정을 따로 두고 라우터에서만 사용자를 구분해야 합니다.

---

## 7. Iceberg 추가 기능

| 기능 | alaturqua | AKKO |
|---|---|---|
| 메타데이터 조회 (스냅샷, 파일 등) | ✅ 전용 Tool 9개 | ⚠️ `"t$snapshots"` 같은 메타데이터 테이블을 SELECT로 직접 조회 (검증 필요) |
| Time travel (`FOR VERSION AS OF`) | ✅ SELECT로 실행 | ✅ SELECT로 실행 |
| Compaction, 스냅샷 만료 | ✅ 전용 Tool 3개 | ⚠️ 쓰기 모드에서 `ALTER TABLE ... EXECUTE`를 SQL로 직접 실행 |
| orphan 파일 정리, 스냅샷 롤백 | ⚠️ 쓰기 모드에서 SQL로 직접 실행 | ⚠️ 쓰기 모드에서 SQL로 직접 실행 (CALL 허용 여부는 검증 필요) |

---

## 8. 쿼리 가능 범위

`RO`는 `TRINO_READ_ONLY` 설정을 뜻합니다. **alaturqua의 기본값은 쓰기 허용**이고, AKKO의 기본값은 읽기 전용입니다.

| 문장 | alaturqua (RO=false, 기본) | alaturqua (RO=true) | AKKO (RO=true, 기본) | AKKO (RO=false) |
|---|---|---|---|---|
| SELECT / WITH | ✅ | ✅ | ✅ | ✅ |
| DESCRIBE, SHOW TABLES 등 | ✅ | ✅ | ✅ | ✅ |
| SHOW CREATE·STATS·GRANTS | ✅ | ✅ | ⚙️ 켜야 함 | ⚙️ 켜야 함 |
| EXPLAIN | ✅ | ✅ (ANALYZE는 거부) | ⚙️ 켜야 함 | ⚙️ 켜야 함 |
| 원본 DB passthrough | ✅ | ⚠️ 통과됨 | ❌ | 검증 필요 |
| INSERT / UPDATE / DELETE / MERGE | ✅ | ❌ | ❌ | ✅ |
| TRUNCATE | ✅ | ❌ | ❌ | ✅ |
| CREATE / DROP / ALTER | ✅ | ❌ | ❌ | ✅ |
| GRANT / REVOKE / CALL | ✅ | ❌ | ❌ | ✅ (CALL은 검증 필요) |

- 서버가 허용하더라도 **최종 실행 여부는 Trino 권한**이 결정합니다.
- alaturqua의 read-only 모드는 SQL의 첫 단어만 검사하므로 우회될 수 있습니다. 반면 AKKO는 SQL을 파싱해서 CTE나 서브쿼리 안에 숨은 쓰기까지 차단합니다.
- 두 서버 모두 호출 1번에 SQL 1문장만 실행합니다.

---

## 9. 라이선스와 커스텀

| 항목 | alaturqua | AKKO |
|---|---|---|
| 상업적 이용, 수정, 재배포 | ✅ 가능 | ✅ 가능 |
| 배포할 때 지킬 의무 | LICENSE 포함, 변경 사실 표시 | LICENSE와 NOTICE 포함, 변경 사실 표시 |
| 의존성 라이선스 | Apache-2.0, BSD-3 | MIT, BSD-3, Apache-2.0 |
| 커스텀 방식 | fork해서 코드 수정 (도구 1개 추가에 약 10줄) | fork 없이 plugin과 extension 패키지로 추가 |

- 사내에서만 쓰고 외부에 배포하지 않으면 사실상 지킬 의무가 없습니다.
- 원작자 이름이나 "Trino" 상표를 제품명이나 홍보에 쓰는 것은 주의해야 합니다.

---

## 10. 다음 단계

1. **Router MCP 구현**: 사용자 검증과 role 판정, 행 수·크기 1차 제한, role에 따라 인스턴스 분기, Trino MCP용 키 부여
2. **AKKO 설정**: `token-policy`로 라우터만 허용, `MCP_EXTRA_READ_COMMANDS` 지정, 읽기 전용과 쓰기 인스턴스 분리
3. **alaturqua 도입 여부 결정**: Iceberg 운영 기능이 필요하면 관리자 전용 인스턴스로 운영 (인증 코드를 추가해야 함)
4. **샌드박스 검증**: AKKO에서 메타데이터 테이블(`$partitions`, `$snapshots`) 조회가 되는지, 쓰기 모드에서 CALL이 허용되는지 확인

---

**참고**
- https://github.com/alaturqua/mcp-trino-python
- https://isainalcik.dev/mcp-trino-python/tools/
- https://github.com/AKKO-p/akko-mcp-trino
