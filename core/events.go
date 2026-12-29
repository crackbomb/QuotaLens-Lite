package main

import (
	"bytes"
	"encoding/json"
	"strconv"
	"strings"
	"time"
)

// Only read fields needed for attribution and counters. No rate limits,
// account details, commands, message content, or project metadata.
type envelope struct {
	At      string  `json:"timestamp"`
	Type    string  `json:"type"`
	Payload payload `json:"payload"`
}

type payload struct {
	settings
	Type         string          `json:"type"`
	ID           string          `json:"id"`
	Session      string          `json:"session_id"`
	Thread       string          `json:"thread_id"`
	Turn         string          `json:"turn_id"`
	Response     string          `json:"response_id"`
	Config       *settings       `json:"thread_settings"`
	Usage        *usage          `json:"usage"`
	Info         *rolling        `json:"info"`
	Source       json.RawMessage `json:"source"`
	ThreadSource string          `json:"thread_source"`
	AgentPath    *string         `json:"agent_path"`
	Parent       string          `json:"parent_thread_id"`
	Forked       string          `json:"forked_from_id"`
	Born         string          `json:"timestamp"`
	Skip         int64           `json:"subagent_history_start_ordinal"`
	Started      int64           `json:"started_at"`
}

type settings struct {
	Model     string          `json:"model"`
	Tier      json.RawMessage `json:"service_tier"`
	Reasoning string          `json:"reasoning_effort"`
	Effort    string          `json:"effort"`
}

type session struct {
	id, active          string
	skip, born          int64
	fork, agent, meta   bool
	defaults            settings
	turns               map[string]*turn
	ordered             []*turn
	high                tokens
	lastTime, lastCount int64
	responses           map[string]bool
	errors, records     int
}

type turn struct {
	mode   settings
	exact  bool
	events []event
}

type event struct {
	group
	tokens
	response   string
	persistent bool
}

func (s *session) metadata(p payload) {
	if s.meta {
		return
	}
	s.meta = true
	s.id = p.ID
	if s.id == "" {
		s.id = p.Session
	}
	s.agent = p.ThreadSource == "subagent" || p.AgentPath != nil ||
		bytes.Contains(p.Source, []byte(`"subagent"`))
	s.fork = s.agent || p.Parent != "" || p.Forked != ""
	if stamp, err := time.Parse(time.RFC3339Nano, p.Born); err == nil {
		s.born = stamp.Unix()
	}
	s.skip = p.Skip
}

// Turn-specific mode changes override thread defaults. A mid-turn settings
// update belongs to a subsequent turn once the current one has usage.
func (s *session) apply(config settings) {
	// A subagent's thread default can differ from the speed of its
	// requests. Only a turn or response can confirm its service tier.
	if s.agent {
		config.Tier = nil
	}
	if config.Model == "" {
		config = settings{}
	}
	s.defaults = config
	t := s.turns[s.active]
	if t == nil || len(t.events) != 0 || config.Model == "" || t.mode.Model != "" && t.mode.Model != config.Model {
		return
	}
	t.mode.Model = config.Model
	if t.mode.Tier == nil {
		t.mode.Tier = config.Tier
	}
	if t.mode.Effort == "" && t.mode.Reasoning == "" {
		t.mode.Effort, t.mode.Reasoning = config.Effort, config.Reasoning
	}
}

func (m *settings) update(next settings) {
	if next.Model != "" && next.Model != m.Model {
		if m.Model != "" {
			*m = settings{}
		}
		m.Model = next.Model
	}
	if next.Tier != nil {
		m.Tier = next.Tier
	}
	if next.Effort != "" || next.Reasoning != "" {
		m.Effort, m.Reasoning = next.Effort, next.Reasoning
	}
}

// An explicit null or unsupported tier must not inherit an earlier speed.
func speed(tier json.RawMessage) string {
	switch string(tier) {
	case `"fast"`, `"priority"`:
		return "fast"
	case `"default"`, `"standard"`:
		return "standard"
	}
	return "unknown"
}

// Never export an arbitrary custom model label. The UI may have prices for
// only a subset of these known names; other models still contribute tokens.
func publicModel(raw string) string {
	name := strings.ToLower(raw)
	switch name {
	case "gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6.1-sol",
		"gpt-6-luna", "gpt-6-sol", "gpt-6-astra", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna",
		"gpt-5.5", "gpt-5.4", "gpt-5.4-mini", "gpt-5.4-nano", "gpt-5.3-codex", "gpt-5.3-codex-spark",
		"gpt-5.2-codex", "gpt-5.2", "gpt-5.1-codex-max", "gpt-5.1-codex", "gpt-5.1-codex-mini",
		"gpt-5.1", "gpt-5-codex", "gpt-5", "gpt-5-mini", "gpt-5-nano", "gpt-4.1", "gpt-4o",
		"o4-mini", "o3", "codex-mini-latest":
		return name
	case "gpt-5.6":
		return "gpt-5.6-sol"
	}
	return "unknown"
}

func (s *session) process(e envelope, ordinal int64, now time.Time) {
	p, kind := e.Payload, e.Type
	if kind == "event_msg" {
		kind = p.Type
	}
	switch kind {
	case "session_meta":
		s.metadata(p)
		return
	case "turn_context", "task_started", "thread_settings_applied", "token_count", "token_usage_record":
	default:
		return
	}
	if p.Thread != "" && p.Thread != s.id {
		return
	}
	at, err := time.Parse(time.RFC3339Nano, e.At)
	if err != nil {
		s.errors++
		return
	}
	if at.After(now) {
		return
	}
	if s.fork && s.skip == 0 && s.born > 0 {
		start := p.Started
		if start <= 0 {
			start = at.Unix()
		}
		if start < s.born {
			return
		}
	}
	if kind == "thread_settings_applied" {
		if p.Config != nil && p.Thread != "" {
			s.apply(*p.Config)
		}
		return
	}

	key := p.Turn
	if key == "" {
		key = s.active
	}
	if kind == "task_started" && p.Turn == "" {
		key = "#" + strconv.FormatInt(ordinal, 10)
	}
	t := s.turns[key]
	if t == nil {
		t = &turn{mode: s.defaults}
		s.turns[key] = t
		s.ordered = append(s.ordered, t)
	}
	if kind == "task_started" || kind == "turn_context" {
		s.active = key
		t.mode.update(p.settings)
		return
	}
	record := event{group: group{Date: at.In(now.Location()).Format(time.DateOnly), Speed: "unknown"}}

	if kind == "token_count" {
		if p.Info == nil {
			return
		}
		// Even when this turn already has precise records, advance the
		// session-wide baseline for later turns that only have totals.
		n, ok := s.delta(*p.Info, at.UnixNano())
		if !ok {
			s.errors++
			return
		}
		if t.exact || n.total() == 0 {
			return
		}
		record.tokens = n
		record.Model = publicModel(t.mode.Model)
		// A cumulative increment can cover more than one request. Do not
		// apply long-context or speed multipliers to the entire increment.
	} else {
		if p.Thread == "" || p.Response == "" || p.Usage == nil {
			s.errors++
			return
		}
		n, ok := p.Usage.parse()
		if !ok {
			s.errors++
			return
		}
		if n.total() == 0 {
			return
		}
		if !t.exact {
			// Precise records replace all approximate deltas for this turn.
			s.records -= len(t.events)
			t.events = nil
			t.exact = true
		}
		if s.responses[p.Response] {
			return
		}
		s.responses[p.Response] = true
		record.tokens = n
		record.response = p.Response
		record.Long = n.input > 272000 && !n.totalOnly
		record.Model = publicModel(p.Model)
		tier := p.Tier
		if tier == nil {
			tier = p.Usage.Tier
		}
		if p.Model != "" && p.Model == t.mode.Model {
			if tier == nil {
				tier = t.mode.Tier
			}
			record.persistent = t.mode.Effort == "persistent" || (t.mode.Effort == "" && t.mode.Reasoning == "persistent")
		}
		record.Speed = speed(tier)
	}
	if record.totalOnly {
		record.Model = "unknown"
	}
	t.events = append(t.events, record)
	s.records++
}
