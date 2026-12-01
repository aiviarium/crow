package main

import (
	"reflect"
	"regexp"
	"testing"
)

// host.js calls main.App.<Method> by name; the Wails service must still have every one of them, promoted from
// core.App, under the same type name. (In the built program the package path is "main"; in a test binary it is the
// import path, so only the type name is checked.)
func TestHostJSMethodsAreBound(t *testing.T) {
	typ := reflect.TypeOf(&App{})
	if typ.Elem().Name() != "App" {
		t.Fatalf("service type is %s, host.js calls main.App", typ.Elem().Name())
	}
	list := regexp.MustCompile(`(?s)const methods = \[(.*?)\];`).FindSubmatch(hostJS)
	if list == nil {
		t.Fatal("no method list in host.js")
	}
	names := regexp.MustCompile(`'(\w+)'`).FindAllSubmatch(list[1], -1)
	if len(names) < 20 {
		t.Fatalf("only %d methods in host.js", len(names))
	}
	for _, m := range names {
		if _, ok := typ.MethodByName(string(m[1])); !ok {
			t.Errorf("host.js calls %s, which main.App does not have", m[1])
		}
	}
	for _, internal := range []string{"Control", "Startup", "Shutdown", "OpenLink", "SetShell"} {
		if _, ok := typ.MethodByName(internal); ok {
			t.Errorf("%s must not be bound", internal)
		}
	}
}
