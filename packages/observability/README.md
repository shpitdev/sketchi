# observability

Workers-compatible Effect telemetry for Sketchi: every finished span, with its
full content, as a row for the spans Pipeline stream.

```mermaid
flowchart LR
  Request["request root span"] --> Owner["request's spans"]
  Spans["spans, logs, metric updates"] --> Owner
  Owner -->|"request scope closes (waitUntil)"| Stream["TELEMETRY_SPANS stream"]
  Stream --> Table["R2 Data Catalog observability.spans"]
```

| Owns                                                 | Does not own                          |
| ---------------------------------------------------- | ------------------------------------- |
| the tracer, logger and metric exporter               | what each span records (its callers)  |
| span rows, their splitting, and per-request sends    | the Pipeline, sink and catalog        |
| request correlation: ray, run, attempt and other IDs | DuckDB views (`tools/ops/src/telemetry`) |
| the stream schema, `spans.schema.json`               | AI Gateway request logging            |

`withTelemetryExport` makes the current span a request's root; the request's
spans are sent when the scope the host passes closes, so the host closes it after
the request's late work, under `waitUntil`.

Limit: a request's rows are sent once, when its scope closes. If the isolate dies
before then, every row of that request is lost; AI Gateway logs still show its
model calls. `withSpanContent` and `SpanContent` name the content
a span records. The layer performs no module-scope I/O and starts no timers.
`makeTelemetryTestSink` receives every span as it finishes, for tests.

The Workers clock advances only on I/O, so many spans share a start time;
`sketchi.span.start_seq` counts span starts within an isolate and orders them.
A Pipelines record cannot exceed 1 MB and a send 5 MB, so a span over about 900 KB
continues across rows that share its IDs (`part_index` of `part_count`); nothing is
truncated, and the `spans` view in `pnpm db` joins them back. Sinks roll a file every
60 seconds, Pipelines' minimum, so a row is queryable about a minute after its request
ends. Ingestion is free; delivery to Iceberg costs $0.06/GB after 50 GB a month.
Code Mode usage rows from before usage moved into spans stay in the
`sketchi-codemode-usage-analytics-{production,preview}-v4` catalogs; `pnpm db` attaches
production's read-only as `codemode_history`.
