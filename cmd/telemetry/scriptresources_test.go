package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestFetchScriptResources(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Query().Get("slug") {
		case "paperclip":
			w.Write([]byte(`{"script":{"install_methods":[{"type":"default","resources":{"cpu":4,"ram":10240,"hdd":20,"os":"Debian","version":"13"}},` +
				`{"type":"alpine","resources":{"cpu":1,"ram":512,"hdd":2,"os":"Alpine","version":3.22}}]}}`))
		case "gone":
			http.NotFound(w, r)
		default:
			w.WriteHeader(http.StatusBadGateway)
		}
	}))
	defer srv.Close()

	res, err := fetchScriptResources(context.Background(), srv.URL+"/", "paperclip")
	if err != nil {
		t.Fatal(err)
	}
	want := []ScriptResourceMethod{
		{Type: "default", OS: "debian", Version: "13", CPU: 4, RAM: 10240, HDD: 20},
		{Type: "alpine", OS: "alpine", Version: "3.22", CPU: 1, RAM: 512, HDD: 2},
	}
	if len(res.Methods) != len(want) {
		t.Fatalf("methods %+v", res.Methods)
	}
	for i := range want {
		if res.Methods[i] != want[i] {
			t.Errorf("method %d = %+v, want %+v", i, res.Methods[i], want[i])
		}
	}

	if res, err := fetchScriptResources(context.Background(), srv.URL, "gone"); err != nil || len(res.Methods) != 0 {
		t.Errorf("a script the website does not list: %+v, %v", res, err)
	}
	if _, err := fetchScriptResources(context.Background(), srv.URL, "broken"); err == nil {
		t.Error("a failing website gave no error")
	}
}
