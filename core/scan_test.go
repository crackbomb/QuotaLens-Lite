package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/klauspost/compress/zstd"
)

// Synthetic records only. The fixtures never open an installed Codex profile.
var testNow = time.Date(2026, 12, 25, 12, 0, 0, 0, time.FixedZone("test", 8*3600))

func put(t *testing.T, home, name, content string) {
	t.Helper()
	path := filepath.Join(home, name)
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
}

func line(kind, payload string) string {
	return fmt.Sprintf(`{"timestamp":"2026-12-23T16:00:01.123Z","type":%q,"payload":%s}`, kind, payload) + "\n"
}

func response(thread, turn, id, model, fields string) string {
	return line("token_usage_record", fmt.Sprintf(`{"thread_id":%q,"turn_id":%q,"response_id":%q,"model":%q,"usage":{%s}}`, thread, turn, id, model, fields))
}

func count(total int) string {
	return line("event_msg", fmt.Sprintf(`{"type":"token_count","info":{"total_token_usage":{"input_tokens":%d,"cached_input_tokens":0,"output_tokens":0}}}`, total))
}

const basic = `"input_tokens":100,"output_tokens":10,"cached_input_tokens":35,"reasoning_output_tokens":4,"cache_write_input_tokens":2`

func TestModeAttributionAndResponsePrecedence(t *testing.T) {
	home := t.TempDir()
	data := line("session_meta", `{"id":"abc"}`) +
		line("event_msg", `{"type":"task_started","turn_id":"one"}`) +
		line("turn_context", `{"turn_id":"one","model":"gpt-6.3-astra","effort":"persistent"}`) +
		line("event_msg", `{"type":"thread_settings_applied","thread_id":"abc","thread_settings":{"model":"gpt-6.3-astra","service_tier":"priority"}}`) +
		count(99) + response("abc", "one", "a", "gpt-6.3-astra", basic) +
		response("abc", "one", "a", "gpt-6.3-astra", basic) +
		line("event_msg", `{"type":"thread_settings_applied","thread_id":"abc","thread_settings":{"model":"gpt-6.3-astra","service_tier":"default"}}`) +
		response("abc", "one", "b", "gpt-6.3-astra", basic) + count(220) +
		line("event_msg", `{"type":"task_started","turn_id":"two"}`) +
		response("abc", "two", "c", "gpt-6.3-astra", basic) +
		response("abc", "two", "d", "gpt-6.3-astra", basic+`,"service_tier":"priority"`) +
		line("event_msg", `{"type":"token_usage_record","thread_id":"abc","response_id":"e","turn_id":"two","service_tier":"standard","model":"gpt-6.3-astra","usage":{"service_tier":"fast","input_tokens":17,"cached_input_tokens":5,"output_tokens":1}}`)
	put(t, home, "sessions/2026/12/23/rollout-a.jsonl", data)
	put(t, home, "archived_sessions/rollout-copy.jsonl", data)
	got := scan(home, testNow)
	want := []row{
		{group: group{"2026-12-24", "gpt-6.3-astra", "fast", false}, Input: 300, Output: 30, Cached: 105, Write: 6, Calls: 3, Persistent: 220},
		{group: group{"2026-12-24", "gpt-6.3-astra", "standard", false}, Input: 117, Output: 11, Cached: 40, Write: 2, Calls: 2},
	}
	if got.Files != 2 || got.Errors != 0 || !reflect.DeepEqual(got.Rows, want) {
		t.Fatalf("unexpected report: %+v", got)
	}
}

func TestSubagentDefaultsCannotProveRequestSpeed(t *testing.T) {
	home := t.TempDir()
	body := line("session_meta", `{"id":"s","source":{"subagent":{"thread_spawn":{}}}}`) +
		line("event_msg", `{"type":"thread_settings_applied","thread_id":"s","thread_settings":{"model":"gpt-6.3-astra","service_tier":"default","reasoning_effort":"persistent"}}`) +
		line("turn_context", `{"turn_id":"one","model":"gpt-6.3-astra"}`) +
		response("s", "one", "a", "gpt-6.3-astra", basic) +
		line("turn_context", `{"turn_id":"two","model":"gpt-6.3-astra","service_tier":"priority"}`) +
		response("s", "two", "b", "gpt-6.3-astra", basic) +
		response("s", "two", "c", "gpt-6.3-astra", basic+`,"service_tier":null`) +
		response("s", "two", "d", "gpt-6.3-astra", basic+`,"service_tier":"standard"`) +
		response("parent", "two", "e", "gpt-6.3-astra", basic)
	put(t, home, "sessions/rollout-child.jsonl", body)
	got := scan(home, testNow)
	if got.Errors != 0 || len(got.Rows) != 3 {
		t.Fatalf("bad rows: %+v", got)
	}
	for _, r := range got.Rows {
		want := map[string]int64{"unknown": 2, "standard": 1, "fast": 1}[r.Speed]
		if r.Calls != want || r.Persistent != want*110 {
			t.Errorf("bad speed or overlap: %+v", r)
		}
	}
}

func TestCumulativeAndForks(t *testing.T) {
	home := t.TempDir()
	data := line("session_meta", `{"id":"a"}`) + line("turn_context", `{"model":"gpt-5.4"}`) +
		count(50) + count(50) + count(110) + count(20) + count(110) + count(120)
	put(t, home, "sessions/rollout-x.jsonl", data)
	put(t, home, "archived_sessions/rollout-x.jsonl", data+count(140))
	child := line("session_meta", `{"id":"b","source":{"subagent":{}},"subagent_history_start_ordinal":3}`) +
		line("session_meta", `{"id":"a"}`) + count(500) +
		line("turn_context", `{"model":"gpt-5.4"}`) +
		line("event_msg", `{"type":"token_count","info":{"total_token_usage":{"input_tokens":200,"output_tokens":0},"last_token_usage":{"input_tokens":12,"output_tokens":0}}}`) +
		count(210)
	put(t, home, "sessions/rollout-y.jsonl", child)
	got := scan(home, testNow)
	if got.Errors != 0 || len(got.Rows) != 1 || got.Rows[0].Input != 162 ||
		got.Rows[0].Model != "gpt-5.4" || got.Rows[0].Approximate != 162 || got.Rows[0].Calls != 6 {
		t.Fatalf("incorrect cumulative totals: %+v", got)
	}
}

func TestLegacyCorrectionDoesNotLeakIntoFollowingTurn(t *testing.T) {
	home := t.TempDir()
	put(t, home, "sessions/rollout-a.jsonl", line("session_meta", `{"id":"x"}`)+
		line("turn_context", `{"turn_id":"one","model":"gpt-5.5"}`)+
		count(100)+response("x", "one", "r", "gpt-5.5", basic)+count(110)+
		line("turn_context", `{"turn_id":"two","model":"gpt-5.5"}`)+count(114))
	got := scan(home, testNow)
	if got.Errors != 0 || len(got.Rows) != 1 || got.Rows[0].Input != 104 || got.Rows[0].Approximate != 4 {
		t.Fatalf("legacy/final overlap: %+v", got)
	}
}

func TestArchivePrefersFinalizedResponseOverMoreDeltas(t *testing.T) {
	home := t.TempDir()
	initial := line("session_meta", `{"id":"a"}`) + line("turn_context", `{"turn_id":"t","model":"gpt-5.5"}`) +
		count(80) + count(110) + count(145)
	put(t, home, "sessions/rollout-x.jsonl", initial)
	put(t, home, "archived_sessions/rollout-x.jsonl", initial+response("a", "t", "id", "gpt-5.5", basic))
	got := scan(home, testNow)
	if got.Errors != 0 || len(got.Rows) != 1 || got.Rows[0].Calls != 1 || got.Rows[0].Input != 100 || got.Rows[0].Approximate != 0 {
		t.Fatalf("archive choice: %+v", got)
	}
}

func TestLegacyTimestampReplayAndArchiveDedup(t *testing.T) {
	home := t.TempDir()
	older := line("event_msg", `{"type":"token_count","info":{"last_token_usage":{"input_tokens":8,"cached_input_tokens":2,"output_tokens":7}}}`)
	body := line("session_meta", `{"id":"a"}`) + line("turn_context", `{"model":"gpt-5.6"}`) + older + older +
		line("turn_context", `{"turn_id":"t","model":"gpt-5.5"}`) + response("a", "t", "exact", "gpt-5.5", basic)
	put(t, home, "sessions/rollout-current.jsonl", body)
	put(t, home, "archived_sessions/rollout-other.jsonl", line("session_meta", `{"id":"b"}`)+response("b", "t", "exact", "gpt-5.5", basic))
	got := scan(home, testNow.In(time.FixedZone("other", -7*3600)))
	if got.Errors != 0 || len(got.Rows) != 2 || got.Rows[0].Date != "2026-12-23" || got.Rows[0].Calls != 1 ||
		got.Rows[1].Model != "gpt-5.6-sol" || got.Rows[1].Calls != 1 || got.Rows[1].Approximate != 15 {
		t.Fatalf("duplicate count or wrong local day: %+v", got)
	}
}

func TestPrivateLabelsAndUnrelatedDirectoriesStayOut(t *testing.T) {
	home := t.TempDir()
	content := line("session_meta", `{"id":"private-thread","cwd":"private-directory"}`) +
		line("response_item", `{"type":"message","content":"private conversation"}`) +
		line("event_msg", `{"type":"token_count","info":null,"rate_limits":{"secret":"private limits"}}`) +
		response("private-thread", "private-turn", "private-response", "gpt-5.5-private", basic)
	put(t, home, "sessions/rollout-private.jsonl", content)
	put(t, home, "sessions/not-a-rollout.jsonl", count(400))
	put(t, home, "sessions/rollout-wrong.txt", count(400))
	put(t, home, "backups/rollout-skip.jsonl", count(400))
	put(t, home, "auth.json", count(400))
	before, err := os.Stat(filepath.Join(home, "sessions/rollout-private.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	got := scan(home, testNow)
	if got.Errors != 0 || got.Files != 1 || len(got.Rows) != 1 || got.Rows[0].Model != "unknown" || got.Rows[0].Input != 100 {
		t.Fatalf("unexpected report: %+v", got)
	}
	data, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(data, []byte("private")) || bytes.Contains(data, []byte("secret")) {
		t.Fatal("unexpected metadata")
	}
	for _, field := range []string{"schema", "scannedAt", "files", "errors", "rows", "date", "model", "speed", "long", "input", "cached", "output", "write", "calls", "persistent", "approximate"} {
		if !bytes.Contains(data, []byte(`"`+field+`":`)) {
			t.Errorf("missing field %q", field)
		}
	}
	after, err := os.Stat(filepath.Join(home, "sessions/rollout-private.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	if after.ModTime() != before.ModTime() || after.Size() != before.Size() {
		t.Fatal("rollout modified")
	}
}

func TestArchiveMultipleFramesAndTruncatedTail(t *testing.T) {
	home := t.TempDir()
	enc, err := zstd.NewWriter(nil, zstd.WithEncoderConcurrency(1))
	if err != nil {
		t.Fatal(err)
	}
	defer enc.Close()
	large := line("response_item", `{"type":"function_call_output","output":"`+strings.Repeat("x", 9<<20)+`"}`)
	prefix := line("session_meta", `{"id":"archive"}`) + large + line("turn_context", `{"model":"gpt-5.5"}`)
	encoded := enc.EncodeAll([]byte(prefix), nil)
	encoded = enc.EncodeAll([]byte(strings.TrimSpace(count(500))), encoded)
	put(t, home, "archived_sessions/rollout-a.jsonl.zst", string(encoded))
	put(t, home, "archived_sessions/rollout-b.jsonl.zst", string(encoded[:len(encoded)-8]))
	put(t, home, "sessions/rollout-live.jsonl", `{"type":"token_count","payload":`)
	got := scan(home, testNow)
	if got.Errors != 1 || len(got.Rows) != 1 || got.Rows[0].Input != 500 || got.Rows[0].Model != "gpt-5.5" {
		t.Fatalf("bad archive handling: %+v", got)
	}
}
