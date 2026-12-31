package main

import (
	"context"
	"net/url"
	"testing"
)

func TestOriginSplit(t *testing.T) {
	got := originSplit(90, 20, 8, 2)
	if got.FailedScript != 10 || got.ScriptFailureRate != 10 {
		t.Errorf("got %+v", got)
	}
	if got := originSplit(0, 3, 3, 0); got.FailedScript != 0 || got.ScriptFailureRate != 0 {
		t.Errorf("only environment failures: %+v", got)
	}
}

func TestMarkEnvironmentHeavy(t *testing.T) {
	app := func(name string, success, env, script, setups int) AppErrorStat {
		return AppErrorStat{App: name, Success: success, Failed: env + script,
			OriginSplit: originSplit(success, env+script, env, 0), envSetups: setups}
	}
	apps := []AppErrorStat{
		app("usual", 950, 30, 20, 25),
		app("suspect", 80, 15, 5, 9),
		app("one-host", 80, 15, 5, 2),
		app("few", 6, 4, 0, 4),
	}
	markEnvironmentHeavy(apps)
	for i, want := range []bool{false, true, false, false} {
		if apps[i].EnvironmentHeavy != want {
			t.Errorf("%s: marked %v, want %v", apps[i].App, apps[i].EnvironmentHeavy, want)
		}
	}
	alone := []AppErrorStat{app("suspect", 80, 15, 5, 9)}
	if markEnvironmentHeavy(alone); alone[0].EnvironmentHeavy {
		t.Error("an app with nothing to compare it to is marked")
	}
}

func TestErrorAnalysisSplitsByOrigin(t *testing.T) {
	ch, _ := newFakeCH(t)
	data, err := ch.FetchErrorAnalysisData(context.Background(), RunFilter{Days: 7})
	if err != nil {
		t.Fatal(err)
	}
	s := data.Summary
	if s.FailedEnvironment != 1 || s.FailedScript != s.Failed-1 || s.ScriptFailureRate >= s.FailureRate {
		t.Errorf("summary %+v", s)
	}
	for _, a := range data.Apps {
		if a.App == "immich" && a.FailedEnvironment != 1 {
			t.Errorf("immich %+v", a.OriginSplit)
		}
	}
	for _, a := range data.AppErrors {
		if a.App == "immich" && a.FailedEnvironment != 1 {
			t.Errorf("immich in app_errors %+v", a.OriginSplit)
		}
	}
	for _, r := range data.RecentErrors {
		if want := map[bool]string{true: originEnvironment, false: originScript}[r.ExecutionID == "immich-0"]; r.ErrorOrigin != want {
			t.Errorf("%s: origin %q, want %q", r.ExecutionID, r.ErrorOrigin, want)
		}
	}
}

func TestOriginFilter(t *testing.T) {
	if f, err := parseRunFilter(url.Values{"origin": {"Environment"}}, 7, 90, ""); err != nil || f.Origin != originEnvironment {
		t.Errorf("origin %q, err %v", f.Origin, err)
	}
	if _, err := parseRunFilter(url.Values{"origin": {"user"}}, 7, 90, ""); err == nil {
		t.Error("an unknown origin is accepted")
	}
	a, b := RunFilter{Days: 7}, RunFilter{Days: 7, Origin: originScript}
	if a.cacheKey("x") == b.cacheKey("x") {
		t.Error("the origin is missing from the cache key")
	}
}
