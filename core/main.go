// Command meter reads Codex rollout files and prints a single aggregate report.
// It does not require sign-in, a database, a network connection or a local cache.
package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Only these fields leave the process. Input includes cache hits and writes.
// Persistent and approximate are subsets of input + output, never additions.
type group struct {
	Date  string `json:"date"`
	Model string `json:"model"`
	Speed string `json:"speed"`
	Long  bool   `json:"long"`
}

type row struct {
	group
	Input       int64 `json:"input"`
	Cached      int64 `json:"cached"`
	Output      int64 `json:"output"`
	Write       int64 `json:"write"`
	Persistent  int64 `json:"persistent"`
	Calls       int64 `json:"calls"`
	Approximate int64 `json:"approximate"`
}

type report struct {
	Schema    int   `json:"schema"`
	ScannedAt int64 `json:"scannedAt"`
	Files     int   `json:"files"`
	Errors    int   `json:"errors"`
	Rows      []row `json:"rows"`
}

func main() {
	home := os.Getenv("CODEX_HOME")
	if home == "" {
		if user, err := os.UserHomeDir(); err == nil && user != "" {
			home = filepath.Join(user, ".codex")
		}
	}
	_ = json.NewEncoder(os.Stdout).Encode(scan(home, time.Now()))
}

func scan(home string, now time.Time) report {
	out := report{Schema: 1, ScannedAt: now.Unix(), Rows: []row{}}
	if home == "" {
		out.Errors++
		return out
	}
	// A session can be present in both directories during archival. A
	// finalized response can replace several older cumulative increments.
	sessions := make(map[string]*session)
	for _, folder := range []string{"sessions", "archived_sessions"} {
		root := filepath.Join(home, folder)
		_ = filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
			if err != nil {
				if path != root || !os.IsNotExist(err) {
					out.Errors++
				}
				return nil
			}
			name := entry.Name()
			if !entry.Type().IsRegular() || !strings.HasPrefix(name, "rollout-") ||
				!(strings.HasSuffix(name, ".jsonl") || strings.HasSuffix(name, ".jsonl.zst")) {
				return nil
			}
			s, err := readFile(path, now)
			if err != nil {
				out.Errors++
				return nil
			}
			out.Files++
			out.Errors += s.errors
			key := s.id
			if key == "" {
				key = "file:" + strings.TrimSuffix(name, ".zst")
			}
			prior := sessions[key]
			if prior == nil || len(s.responses) > len(prior.responses) ||
				len(s.responses) == len(prior.responses) && s.records > prior.records {
				sessions[key] = s
			}
			return nil
		})
	}

	keys := make([]string, 0, len(sessions))
	for key := range sessions {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	seen := make(map[string]bool)
	rows := make(map[group]*row)
	for _, key := range keys {
		for _, t := range sessions[key].ordered {
			for _, event := range t.events {
				// Official response IDs also deduplicate copied turns between
				// threads. Older cumulative events have no such identifier.
				if event.response != "" {
					if seen[event.response] {
						continue
					}
					seen[event.response] = true
				}
				if rows[event.group] == nil {
					rows[event.group] = &row{group: event.group}
				}
				r := rows[event.group]
				n := event.tokens
				if n.total() > maxSafe-r.Input-r.Output {
					out.Errors++
					continue
				}
				r.Input += n.input
				r.Output += n.output
				r.Cached += n.cached
				r.Write += n.write
				r.Calls++
				if event.persistent {
					r.Persistent += n.total()
				}
				if n.approximate {
					r.Approximate += n.total()
				}
			}
		}
	}
	for _, r := range rows {
		out.Rows = append(out.Rows, *r)
	}
	sort.Slice(out.Rows, func(i, j int) bool {
		a, b := out.Rows[i], out.Rows[j]
		if a.Date != b.Date {
			return a.Date < b.Date
		}
		if a.Model != b.Model {
			return a.Model < b.Model
		}
		if a.Speed != b.Speed {
			return a.Speed < b.Speed
		}
		return !a.Long && b.Long
	})
	return out
}
