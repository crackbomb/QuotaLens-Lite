package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"os"
	"strings"
	"time"

	"github.com/klauspost/compress/zstd"
)

func readFile(path string, now time.Time) (*session, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	stat, err := f.Stat()
	if err != nil {
		return nil, err
	}
	// Fix a boundary even if the client is appending to an active log.
	input := io.LimitReader(f, stat.Size())
	if strings.HasSuffix(path, ".zst") {
		decoder, err := zstd.NewReader(input, zstd.WithDecoderConcurrency(1), zstd.WithDecoderMaxWindow(128<<20))
		if err != nil {
			return nil, err
		}
		defer decoder.Close()
		input = decoder
	}
	s := &session{turns: make(map[string]*turn), responses: make(map[string]bool)}
	return s, s.read(input, now)
}

var tags = [][]byte{
	[]byte(`"session_meta"`), []byte(`"turn_context"`), []byte(`"task_started"`),
	[]byte(`"thread_settings_applied"`), []byte(`"token_usage_record"`), []byte(`"token_count"`),
}

// Codex writes event types in the header. Skip conversation, tool and image
// records without assembling their (sometimes multi-megabyte) bodies.
func relevant(header []byte) bool {
	header = header[:min(len(header), 1024)]
	for _, tag := range tags {
		if bytes.Contains(header, tag) {
			return true
		}
	}
	return false
}

func (s *session) read(input io.Reader, now time.Time) error {
	const maxRecord = 8 << 20
	reader := bufio.NewReaderSize(input, 64<<10)
	for ordinal := int64(0); ; ordinal++ {
		first, err := reader.ReadSlice('\n')
		keep := ordinal >= s.skip && relevant(first)
		line := first
		if err == bufio.ErrBufferFull {
			if keep {
				line = bytes.Clone(first)
			}
			for err == bufio.ErrBufferFull {
				var part []byte
				part, err = reader.ReadSlice('\n')
				if keep && len(line)+len(part) > maxRecord {
					keep = false
					s.errors++
				}
				if keep {
					line = append(line, part...)
				}
			}
		}
		if err != nil && err != io.EOF {
			return err
		}
		if keep {
			if ordinal == 0 {
				line = bytes.TrimPrefix(line, []byte("\xef\xbb\xbf"))
			}
			var e envelope
			if decodeErr := json.Unmarshal(line, &e); decodeErr != nil {
				// An incomplete trailing line is common during a live write.
				if err != io.EOF || json.Valid(line) {
					s.errors++
				}
			} else {
				s.process(e, ordinal, now)
			}
		}
		if err == io.EOF {
			return nil
		}
	}
}
