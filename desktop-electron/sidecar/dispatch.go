package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"sort"
)

var errorType = reflect.TypeFor[error]()

// dispatcher calls a bound object's exported methods by name with JSON arguments, the way Wails' Call.ByName does:
// one JSON value per parameter, and a result of (), (value), (error) or (value, error).
type dispatcher struct {
	recv    reflect.Value
	methods map[string]reflect.Method
}

func newDispatcher(recv any) *dispatcher {
	v := reflect.ValueOf(recv)
	t := v.Type()
	d := &dispatcher{recv: v, methods: map[string]reflect.Method{}}
	for i := range t.NumMethod() {
		m := t.Method(i)
		d.methods[m.Name] = m
	}
	return d
}

// Names lists the methods the page can call, sorted.
func (d *dispatcher) Names() []string {
	out := make([]string, 0, len(d.methods))
	for n := range d.methods {
		out = append(out, n)
	}
	sort.Strings(out)
	return out
}

// Call runs method with args. A panic in the method comes back as an error.
func (d *dispatcher) Call(method string, args []json.RawMessage) (result any, err error) {
	m, ok := d.methods[method]
	if !ok {
		return nil, fmt.Errorf("unknown method %q", method)
	}
	mt := m.Type // includes the receiver
	if n := mt.NumIn() - 1; len(args) != n {
		return nil, fmt.Errorf("%s expects %d arguments, got %d", method, n, len(args))
	}
	in := []reflect.Value{d.recv}
	for i, raw := range args {
		p := reflect.New(mt.In(i + 1))
		if len(raw) > 0 {
			if err := json.Unmarshal(raw, p.Interface()); err != nil {
				return nil, fmt.Errorf("%s: argument %d: %w", method, i+1, err)
			}
		}
		in = append(in, p.Elem())
	}
	defer func() {
		if r := recover(); r != nil {
			result, err = nil, fmt.Errorf("%s: panic: %v", method, r)
		}
	}()
	out := m.Func.Call(in)
	switch len(out) {
	case 0:
		return nil, nil
	case 1:
		if mt.Out(0) == errorType {
			return nil, asError(out[0])
		}
		return out[0].Interface(), nil
	case 2:
		return out[0].Interface(), asError(out[1])
	}
	return nil, errors.New(method + ": unsupported result shape")
}

func asError(v reflect.Value) error {
	if v.IsNil() {
		return nil
	}
	return v.Interface().(error)
}
