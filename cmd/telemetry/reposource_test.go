package main

import "testing"

func TestValidateFilesDevScriptsUnderOneSource(t *testing.T) {
	cases := []struct{ source, slug string }{
		{"DevScripts", ""},
		{"ProxmoxVED", ""},
		{"", "community-scripts/DevScripts"},
		{"", "community-scripts/ProxmoxVED"},
	}
	for _, c := range cases {
		in := TelemetryIn{RandomID: "r", Type: "lxc", NSAPP: "debian", Status: "success", RepoSource: c.source, RepoSlug: c.slug}
		if err := validate(&in); err != nil {
			t.Fatalf("source %q slug %q: %v", c.source, c.slug, err)
		}
		if in.RepoSource != "DevScripts" {
			t.Errorf("source %q slug %q: got %q, want DevScripts", c.source, c.slug, in.RepoSource)
		}
	}
}

func TestRepoSourcePredDevScriptsIncludesLegacyRows(t *testing.T) {
	for _, source := range []string{"DevScripts", "ProxmoxVED"} {
		pred, args := repoSourcePred(source)
		if pred != repoSourceExpr+" IN ('DevScripts','ProxmoxVED')" || args != nil {
			t.Errorf("%s: got %q %v", source, pred, args)
		}
	}
}

func TestValidateFilesBySlug(t *testing.T) {
	cases := []struct{ source, slug, want string }{
		{"external", "community-scripts/Incus", "Incus"},
		{"", "community-scripts/incus", "Incus"},
		{"", "Heretek-AI/ProxmoxVE", "external"},
		{"ProxmoxVE", "Kobii-git/rackpad", "external"},
		{"external", "community-scripts/ProxmoxVE", "ProxmoxVE"},
		{"ProxmoxVE", "", "ProxmoxVE"},
	}
	for _, c := range cases {
		in := TelemetryIn{RandomID: "r", Type: "lxc", NSAPP: "debian", Status: "success", RepoSource: c.source, RepoSlug: c.slug}
		if err := validate(&in); err != nil {
			t.Fatalf("source %q slug %q: %v", c.source, c.slug, err)
		}
		if in.RepoSource != c.want {
			t.Errorf("source %q slug %q: got %q, want %q", c.source, c.slug, in.RepoSource, c.want)
		}
	}
}

func TestRepoSourcePredIncus(t *testing.T) {
	pred, args := repoSourcePred("Incus")
	if pred != repoSourceExpr+" = ?" || len(args) != 1 || args[0] != "Incus" {
		t.Errorf("got %q %v", pred, args)
	}
}
