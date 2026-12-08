package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// The resources a script asks for, as the website lists them. The dashboard
// compares a failed run's container with them: a run given less than the
// script needs fails for reasons the script cannot fix.

type ScriptResources struct {
	Methods []ScriptResourceMethod `json:"methods"`
}

type ScriptResourceMethod struct {
	Type    string `json:"type"`
	OS      string `json:"os"`
	Version string `json:"version"`
	CPU     int    `json:"cpu"`
	RAM     int    `json:"ram"`
	HDD     int    `json:"hdd"`
}

var scriptSlugPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,99}$`)

func fetchScriptResources(ctx context.Context, site, slug string) (*ScriptResources, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		strings.TrimRight(site, "/")+"/api/script-detail?slug="+url.QueryEscape(slug), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "community-scripts-telemetry")
	resp, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	// Apps the website does not list (removed, renamed, DevScripts only) have nothing to compare with.
	if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusBadRequest {
		return &ScriptResources{Methods: []ScriptResourceMethod{}}, nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("website answered %d for %s", resp.StatusCode, slug)
	}
	var body struct {
		Script struct {
			InstallMethods []struct {
				Type      string `json:"type"`
				Resources struct {
					CPU     float64         `json:"cpu"`
					RAM     float64         `json:"ram"`
					HDD     float64         `json:"hdd"`
					OS      string          `json:"os"`
					Version json.RawMessage `json:"version"`
				} `json:"resources"`
			} `json:"install_methods"`
		} `json:"script"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&body); err != nil {
		return nil, err
	}
	out := &ScriptResources{Methods: []ScriptResourceMethod{}}
	for _, m := range body.Script.InstallMethods {
		r := m.Resources
		out.Methods = append(out.Methods, ScriptResourceMethod{
			Type:    m.Type,
			OS:      strings.ToLower(r.OS),
			Version: strings.Trim(string(r.Version), `"`),
			CPU:     int(r.CPU),
			RAM:     int(r.RAM),
			HDD:     int(r.HDD),
		})
	}
	return out, nil
}
