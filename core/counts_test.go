package main

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestCounterValidation(t *testing.T) {
	cases := []struct {
		body   string
		total  int64
		approx bool
	}{
		{basic, 110, false},
		{`"input_tokens":"100","output_tokens":10,"cached_input_tokens":"35","total_tokens":"110"`, 110, false},
		{`"cached_input_tokens":2,"input_tokens":8,"total_tokens":9`, 9, true},
		{`"output_tokens":4,"total_tokens":9`, 9, true},
		{`"input_tokens":7,"output_tokens":5`, 12, true},
		{`"total_tokens":13`, 13, true},
		{`"total_tokens":false`, -1, false},
		{`"total_tokens":1.5`, -1, false},
		{`"input_tokens":-1,"output_tokens":5`, -1, false},
		{`"input_tokens":9,"cached_input_tokens":8,"cache_write_input_tokens":2,"output_tokens":1`, -1, false},
		{`"input_tokens":10,"output_tokens":2,"reasoning_output_tokens":3`, -1, false},
		{`"input_tokens":1,"output_tokens":1,"total_tokens":1`, -1, false},
		{`"input_tokens":2,"total_tokens":1`, -1, false},
		{`"input_tokens":9007199254740991,"output_tokens":1`, -1, false},
		{`"total_tokens":9007199254740992`, -1, false},
		{`"input_tokens":1`, -1, false},
	}
	for _, tc := range cases {
		var u usage
		err := json.Unmarshal([]byte("{"+tc.body+"}"), &u)
		value, ok := u.parse()
		if tc.total < 0 {
			if err == nil && ok {
				t.Errorf("accepted invalid usage %s", tc.body)
			}
		} else if err != nil || !ok || value.total() != tc.total || value.approximate != tc.approx {
			t.Errorf("usage %s got %+v %v %v", tc.body, value, ok, err)
		}
	}
}

func TestLongTierIsPerRequest(t *testing.T) {
	home := t.TempDir()
	body := line("session_meta", `{"id":"x"}`) + line("turn_context", `{"turn_id":"t","model":"gpt-5.4","service_tier":"priority"}`)
	for i, n := range []int{272000, 200000, 272001, 300000} {
		body += response("x", "t", fmt.Sprint(i), "gpt-5.4", fmt.Sprintf(`"input_tokens":%d,"cached_input_tokens":100000,"output_tokens":10`, n))
	}
	put(t, home, "sessions/rollout-long.jsonl", body)
	got := scan(home, testNow)
	if got.Errors != 0 || len(got.Rows) != 2 || got.Rows[0].Long || !got.Rows[1].Long ||
		got.Rows[0].Speed != "fast" || got.Rows[0].Input != 472000 || got.Rows[1].Input != 572001 ||
		got.Rows[1].Cached != 200000 {
		t.Fatalf("%+v", got)
	}
}

func TestTotalOnlyRemainsUnpriced(t *testing.T) {
	home := t.TempDir()
	put(t, home, "sessions/rollout-total.jsonl", line("session_meta", `{"id":"x"}`)+
		response("x", "t", "a", "gpt-5.5", `"total_tokens":410000`)+
		response("x", "t", "b", "gpt-5.5", `"total_tokens":false`))
	got := scan(home, testNow)
	if got.Errors != 1 || len(got.Rows) != 1 || got.Rows[0].Input != 410000 || got.Rows[0].Model != "unknown" ||
		got.Rows[0].Long || got.Rows[0].Approximate != 410000 {
		t.Fatalf("unknown split: %+v", got)
	}
}
