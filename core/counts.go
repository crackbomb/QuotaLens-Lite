package main

import (
	"encoding/json"
	"strconv"
)

// The output is consumed as JavaScript numbers.
const maxSafe = 1<<53 - 1

// Some older clients encode integer counters as strings. json.Number
// preserves the original digits and keeps missing counters distinct from 0.
type usage struct {
	Input     json.Number     `json:"input_tokens"`
	Cached    json.Number     `json:"cached_input_tokens"`
	Output    json.Number     `json:"output_tokens"`
	Reasoning json.Number     `json:"reasoning_output_tokens"`
	Write     json.Number     `json:"cache_write_input_tokens"`
	Total     json.Number     `json:"total_tokens"`
	Tier      json.RawMessage `json:"service_tier"`
}

type tokens struct {
	input, cached, output, write int64
	approximate, totalOnly       bool
}

func (n tokens) total() int64 { return n.input + n.output }

func (u usage) parse() (tokens, bool) {
	fields := [...]json.Number{u.Input, u.Cached, u.Output, u.Reasoning, u.Write, u.Total}
	var values [len(fields)]int64
	for i, text := range fields {
		if text == "" {
			continue
		}
		value, err := strconv.ParseUint(string(text), 10, 53)
		if err != nil {
			return tokens{}, false
		}
		values[i] = int64(value)
	}
	n := tokens{input: values[0], cached: values[1], output: values[2], write: values[4]}
	reasoning, total := values[3], values[5]
	if u.Input == "" || u.Output == "" {
		if u.Total == "" {
			return tokens{}, false
		}
		n.approximate = true
		switch {
		case u.Input == "" && u.Output == "":
			// Keep the total visible but unpriced. There is no sound way
			// to guess the input/output split from a single number.
			if n.cached+n.write+reasoning > total {
				return tokens{}, false
			}
			return tokens{input: total, totalOnly: true, approximate: true}, true
		case u.Input == "":
			n.input = total - n.output
		default:
			n.output = total - n.input
		}
	}
	if n.cached+n.write > n.input || reasoning > n.output || n.total() > maxSafe ||
		(u.Total != "" && n.total() != total) {
		return tokens{}, false
	}
	if u.Cached == "" && n.input > 0 {
		n.approximate = true
	}
	return n, true
}

func (n tokens) minus(previous tokens) tokens {
	delta := tokens{input: n.input - previous.input, output: n.output - previous.output,
		cached: n.cached - previous.cached, write: n.write - previous.write, approximate: true}
	if previous.totalOnly || n.totalOnly || delta.input < 0 || delta.output < 0 {
		return tokens{input: delta.total(), approximate: true, totalOnly: true}
	}
	if delta.cached < 0 || delta.cached > delta.input {
		delta.cached = 0
	}
	if delta.write < 0 || delta.write+delta.cached > delta.input {
		delta.write = 0
	}
	return delta
}

type rolling struct {
	Total *usage `json:"total_token_usage"`
	Last  *usage `json:"last_token_usage"`
}

// A cumulative token_count often repeats on quota changes. Ignore replays
// and never assume a falling counter represents a fresh paid request.
func (s *session) delta(info rolling, at int64) (tokens, bool) {
	if info.Total == nil {
		if info.Last == nil {
			return tokens{}, true
		}
		n, ok := info.Last.parse()
		if !ok {
			return tokens{}, false
		}
		if s.lastTime == at && s.lastCount == n.total() {
			return tokens{}, true
		}
		s.lastTime, s.lastCount = at, n.total()
		n.approximate = true
		return n, true
	}
	current, ok := info.Total.parse()
	if !ok {
		return tokens{}, false
	}
	previous := s.high
	if current.total() <= previous.total() {
		return tokens{}, true
	}
	s.high = current
	if s.fork && previous.total() == 0 {
		// The initial total on a fork may include its parent's full history.
		if info.Last == nil {
			return tokens{}, true
		}
		n, ok := info.Last.parse()
		if !ok || n.total() > current.total() {
			return tokens{}, false
		}
		n.approximate = true
		return n, true
	}
	return current.minus(previous), true
}
