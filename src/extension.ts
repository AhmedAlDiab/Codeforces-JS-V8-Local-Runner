import * as vscode from "vscode";
import * as vm from "vm";

function getActiveEditorCode(): string {
  const ed = vscode.window.activeTextEditor;
  if (!ed) throw new Error("Open your JS solution file in the editor first.");
  return ed.document.getText();
}

function runJsWithReadlinePrint(
  code: string,
  input: string,
  timeoutMs: number,
  maxOutputChars: number
): string {
  const lines = input.split(/\r?\n/);
  let idx = 0;

  let output = "";
  const safeAppend = (s: string) => {
    if (output.length >= maxOutputChars) return;
    const rem = maxOutputChars - output.length;
    output += s.length <= rem ? s : s.slice(0, rem);
  };

  const sandbox: any = {
    readline: () => (idx < lines.length ? lines[idx++] : ""),
    print: (...args: any[]) => safeAppend(args.map(String).join(" ") + "\n"),
    console: {
      log: (...args: any[]) => safeAppend(args.map(String).join(" ") + "\n"),
      error: (...args: any[]) => safeAppend(args.map(String).join(" ") + "\n"),
    },
    Math,
    Date,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    RegExp,
    BigInt,
    Map,
    Set,
    Promise,
  };

  const context = vm.createContext(sandbox);

  try {
    const wrapped = `"use strict";\n(function(){\n${code}\n})();`;
    const script = new vm.Script(wrapped, { filename: "solution.js" });
    script.runInContext(context, { timeout: timeoutMs });
  } catch (e: any) {
    const msg = e?.stack || e?.message || String(e);
    return `Runtime Error:\n${msg}`;
  }

  return output.trimEnd();
}

class CfLocalRunnerViewProvider implements vscode.WebviewViewProvider {
  // MUST MATCH package.json contributes.views[*].id
  public static readonly viewType = "cfLocalRunner.view";

  resolveWebviewView(view: vscode.WebviewView): void {
  view.webview.options = { enableScripts: true };
  view.webview.html = this.getHtml();

  // Auto-expand view width once (no UI button)
  setTimeout(async () => {
    try {
      await vscode.commands.executeCommand("cfLocalRunner.view.focus").then(undefined, () => {});
      for (let i = 0; i < 6; i++) {
        await vscode.commands.executeCommand("workbench.action.increaseViewSize");
      }
    } catch {
      // ignore
    }
  }, 150);

  view.webview.onDidReceiveMessage(async (msg) => {
    if (!msg) return;

    try {
      const cfg = vscode.workspace.getConfiguration("cfLocal");
      const timeoutMs = cfg.get<number>("timeoutMs", 2000);
      const maxOutputChars = cfg.get<number>("maxOutputChars", 200000);

      const code = getActiveEditorCode();

      if (msg.type === "runOne") {
        const input = String(msg.input ?? "");
        const output = runJsWithReadlinePrint(code, input, timeoutMs, maxOutputChars);

        view.webview.postMessage({
          type: "oneResult",
          id: String(msg.id ?? ""),
          output,
        });
        return;
      }

      if (msg.type === "runAll") {
        const cases: Array<{ id: string; input: string }> = Array.isArray(msg.cases) ? msg.cases : [];

        const results = cases.map((c) => ({
          id: c.id,
          output: runJsWithReadlinePrint(code, String(c.input ?? ""), timeoutMs, maxOutputChars),
        }));

        view.webview.postMessage({ type: "allResults", results });
        return;
      }
    } catch (e: any) {
      view.webview.postMessage({
        type: "fatal",
        message: `Error:\n${e?.message ?? String(e)}`,
      });
    }
  });
}


  private getHtml(): string {
  const nonce = String(Date.now());

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    :root {
      color-scheme: light dark;
      --bg: var(--vscode-sideBar-background);
      --panel: var(--vscode-editor-background);
      --panel2: color-mix(in srgb, var(--vscode-editor-background) 92%, transparent);
      --text: var(--vscode-foreground);
      --muted: var(--vscode-descriptionForeground);
      --border: var(--vscode-panel-border);
      --input-bg: var(--vscode-input-background);
      --input-fg: var(--vscode-input-foreground);
      --input-border: var(--vscode-input-border);
      --accent: var(--vscode-button-background);
      --accent-fg: var(--vscode-button-foreground);
      --accent-hover: var(--vscode-button-hoverBackground);
      --danger: var(--vscode-errorForeground);
      --ok: #2ea043;
      --ok-bg: rgba(46,160,67,.12);
      --bad-bg: rgba(255,80,80,.12);
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0;
      background: var(--bg); color: var(--text);
      font-family: Inter, Segoe UI, system-ui, sans-serif;
      height: 100%;
    }

    .wrap {
      padding: 8px;
      display: grid;
      gap: 8px;
      min-width: 0;
    }

    .card {
      background: var(--panel);
      border: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
      border-radius: 12px;
      overflow: hidden;
      min-width: 0;
    }

    .head {
      padding: 10px;
      font-weight: 700;
      border-bottom: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
      background: linear-gradient(
        120deg,
        color-mix(in srgb, var(--accent) 18%, transparent),
        color-mix(in srgb, var(--accent) 6%, transparent)
      );
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 8px;
      align-items: center;
      min-width: 0;
    }

    .title {
      font-size: clamp(16px, 4.8vw, 30px);
      line-height: 1.1;
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .score {
      font-size: clamp(11px, 3.2vw, 20px);
      color: var(--muted);
      border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
      border-radius: 999px;
      padding: 3px 8px;
      background: var(--panel2);
      white-space: nowrap;
    }

    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      padding: 10px;
      border-bottom: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
      background: var(--panel2);
    }


    button {
      border: 1px solid transparent;
      border-radius: 10px;
      padding: 8px 12px;
      cursor: pointer;
      font-size: 12px;
      font-weight: 700;
    }


    .run { background: var(--accent); color: var(--accent-fg); }
    .run:hover { background: var(--accent-hover); }

    .ghost {
      background: transparent;
      color: var(--text);
      border-color: color-mix(in srgb, var(--border) 80%, transparent);
    }
    .ghost:hover { background: color-mix(in srgb, var(--accent) 10%, transparent); }

    .danger {
      background: transparent;
      color: var(--danger);
      border-color: color-mix(in srgb, var(--danger) 60%, transparent);
    }
    .danger:hover { background: color-mix(in srgb, var(--danger) 10%, transparent); }

    .status {
      margin-left: auto;
      font-size: 12px;
      color: var(--muted);
      min-width: 32px;
    }


    .list {
      display: grid;
      gap: 10px;
      padding: 10px;
    }

    .tc {
      border: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
      border-radius: 10px;
      background: var(--panel2);
      overflow: hidden;
      min-width: 0;
    }

    .tcHead {
      grid-template-columns: 16px 1fr auto auto;
      align-items: center;
      gap: 6px;
      padding: 8px 10px;
      border-bottom: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
      min-width: 0;
      display: grid;
    }


    .caret {
      width: 18px;
      text-align: center;
      cursor: pointer;
      user-select: none;
      opacity: .85;
      font-size: 11px;
    }

    .tcName {
      min-width: 0;
      width: 100%;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: var(--text);
      font: inherit;
      font-size: 12px;
      font-weight: 700;
      padding: 6px 8px;
      outline: none;
    }

    .tcName:focus {
      border-color: color-mix(in srgb, var(--accent) 60%, var(--border) 40%);
      background: color-mix(in srgb, var(--accent) 8%, transparent);
    }

    .mini {
      font-size: 11px;
      padding: 5px 8px;
      border-radius: 7px;
      width: auto;
    }


    .tcBody {
      padding: 10px;
      display: grid;
      gap: 8px;
      min-width: 0;
    }

    .hidden { display: none; }

    .label {
      font-size: 12px;
      color: var(--muted);
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      min-width: 0;
    }

    .copyBtn {
      border: 0;
      background: transparent;
      color: var(--muted);
      padding: 0;
      font-size: 11px;
      cursor: pointer;
      width: auto;
    }
    .copyBtn:hover { color: var(--text); }

    textarea {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
      resize: vertical;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      padding: 8px;
      border-radius: 8px;
      border: 1px solid color-mix(in srgb, var(--input-border) 80%, transparent);
      background: var(--input-bg);
      color: var(--input-fg);
      min-height: 86px;
      outline: none;
    }
    textarea:focus {
      border-color: color-mix(in srgb, var(--accent) 70%, var(--input-border) 30%);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 20%, transparent);
    }

    .out { min-height: 92px; }

    .badge {
      display: inline-flex;
      align-items: center;
      border-radius: 999px;
      padding: 3px 10px;
      font-size: 11px;
      font-weight: 700;
      border: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
      color: var(--muted);
      background: transparent;
    }
    .badge.pass { color: var(--ok); background: var(--ok-bg); border-color: color-mix(in srgb, var(--ok) 60%, transparent); }
    .badge.fail { color: var(--danger); background: var(--bad-bg); border-color: color-mix(in srgb, var(--danger) 60%, transparent); }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="card">
      <div class="head">
        <div class="title">CF Local Runner</div>
        <div class="score" id="score">0 / 0 passed</div>
      </div>

      <div class="toolbar">
        <button class="run" id="runAll">Run All</button>
        <button class="ghost" id="addCase">+ Add Testcase</button>
        <span class="status" id="status">Idle</span>
      </div>


      <div class="list" id="caseList"></div>
    </section>
  </div>

<script nonce="${nonce}">
(() => {
  const vscode = acquireVsCodeApi();

  const elList = document.getElementById("caseList");
  const elScore = document.getElementById("score");
  const elStatus = document.getElementById("status");
  const runAllBtn = document.getElementById("runAll");
  const addCaseBtn = document.getElementById("addCase");  

  const saved = vscode.getState();
  let state = saved && Array.isArray(saved.cases) ? saved : {
    cases: [
      { id: uid(), name: "TC 1", input: "", expected: "", output: "", passed: null, collapsed: false }
    ]
  };

  function uid() {
    return "c" + Math.random().toString(36).slice(2, 10);
  }

  function persist() {
    vscode.setState(state);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function norm(s) {
    return String(s ?? "").replace(/\\r\\n/g, "\\n").trimEnd();
  }

  function updatePassed(c) {
    const exp = norm(c.expected);
    if (!exp.length) {
      c.passed = null;
      return;
    }
    c.passed = norm(c.output) === exp;
  }

  function setStatus(text) {
    elStatus.textContent = text;
  }

  function recalcScore() {
    const total = state.cases.length;
    let pass = 0;
    for (const c of state.cases) if (c.passed === true) pass++;
    elScore.textContent = pass + " / " + total + " passed";
  }

  function caseIndex(id) {
    return state.cases.findIndex(c => c.id === id);
  }

  function addCase() {
    const n = state.cases.length + 1;
    state.cases.push({
      id: uid(),
      name: "TC " + n,
      input: "",
      expected: "",
      output: "",
      passed: null,
      collapsed: false
    });
    persist();
    render();
    setStatus("Testcase added");
  }

  function deleteCase(id) {
    if (state.cases.length <= 1) {
      setStatus("At least one testcase is required");
      return;
    }
    state.cases = state.cases.filter(c => c.id !== id);
    persist();
    render();
    setStatus("Testcase deleted");
  }

  function runOne(id) {
    const i = caseIndex(id);
    if (i < 0) return;
    const c = state.cases[i];
    setStatus("Running " + c.name + "...");
    vscode.postMessage({ type: "runOne", id: c.id, input: c.input });
  }

  function runAll() {
    setStatus("Running all testcases...");
    const payload = state.cases.map(c => ({ id: c.id, input: c.input }));
    vscode.postMessage({ type: "runAll", cases: payload });
  }

  async function copyText(s) {
    try {
      await navigator.clipboard.writeText(s ?? "");
      setStatus("Copied");
      setTimeout(() => setStatus("Idle"), 700);
    } catch {
      setStatus("Copy failed");
      setTimeout(() => setStatus("Idle"), 1000);
    }
  }

  function render() {
    recalcScore();

    elList.innerHTML = state.cases.map((c) => {
      const badgeClass = c.passed === true ? "pass" : (c.passed === false ? "fail" : "");
      const badgeText = c.passed === null ? "Not checked" : (c.passed ? "Passed" : "Failed");

      return \`
      <div class="tc" data-id="\${c.id}">
        <div class="tcHead">
          <div class="caret" data-act="toggle">\${c.collapsed ? "▸" : "▾"}</div>
          <input class="tcName" data-act="rename" value="\${escapeHtml(c.name)}" />
          <button class="mini run" data-act="runOne">Run</button>
          <button class="mini danger" data-act="delete">Del</button>
        </div>

        <div class="tcBody \${c.collapsed ? "hidden" : ""}">
          <div class="label">
            <span>Input</span>
            <button class="copyBtn" data-act="copyInput">Copy</button>
          </div>
          <textarea data-act="input">\${escapeHtml(c.input)}</textarea>

          <div class="label">
            <span>Expected Output</span>
            <button class="copyBtn" data-act="copyExpected">Copy</button>
          </div>
          <textarea data-act="expected">\${escapeHtml(c.expected)}</textarea>

          <div class="label">
            <span>Output</span>
            <button class="copyBtn" data-act="copyOutput">Copy</button>
          </div>
          <textarea class="out" data-act="output" readonly>\${escapeHtml(c.output)}</textarea>

          <span class="badge \${badgeClass}">\${badgeText}</span>
        </div>
      </div>\`;
    }).join("");

    persist();
  }

  runAllBtn.addEventListener("click", runAll);
  addCaseBtn.addEventListener("click", addCase); 

  elList.addEventListener("click", (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLElement)) return;

    const row = target.closest(".tc");
    if (!row) return;
    const id = row.getAttribute("data-id");
    if (!id) return;

    const i = caseIndex(id);
    if (i < 0) return;
    const c = state.cases[i];

    const act = target.getAttribute("data-act");
    if (!act) return;

    switch (act) {
      case "toggle":
        c.collapsed = !c.collapsed;
        render();
        return;
      case "runOne":
        runOne(id);
        return;
      case "delete":
        deleteCase(id);
        return;
      case "copyInput":
        copyText(c.input);
        return;
      case "copyExpected":
        copyText(c.expected);
        return;
      case "copyOutput":
        copyText(c.output);
        return;
    }
  });

  elList.addEventListener("input", (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLElement)) return;

    const row = target.closest(".tc");
    if (!row) return;
    const id = row.getAttribute("data-id");
    if (!id) return;

    const i = caseIndex(id);
    if (i < 0) return;
    const c = state.cases[i];

    const act = target.getAttribute("data-act");
    if (act === "rename" && target instanceof HTMLInputElement) {
      c.name = target.value || ("TC " + (i + 1));
      persist();
      return;
    }
    if (act === "input" && target instanceof HTMLTextAreaElement) {
      c.input = target.value;
      persist();
      return;
    }
    if (act === "expected" && target instanceof HTMLTextAreaElement) {
      c.expected = target.value;
      updatePassed(c);
      persist();
      render();
      return;
    }
  });

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg) return;

    if (msg.type === "oneResult") {
      const i = caseIndex(String(msg.id ?? ""));
      if (i >= 0) {
        state.cases[i].output = String(msg.output ?? "");
        updatePassed(state.cases[i]);
        render();
        setStatus(state.cases[i].name + " finished");
      }
      return;
    }

    if (msg.type === "allResults") {
      const arr = Array.isArray(msg.results) ? msg.results : [];
      const map = new Map(arr.map(r => [String(r.id), String(r.output ?? "")]));

      for (const c of state.cases) {
        if (map.has(c.id)) c.output = map.get(c.id) || "";
        updatePassed(c);
      }

      render();
      setStatus("All testcases finished");
      return;
    }

    if (msg.type === "status") {
      setStatus(String(msg.text || "Idle"));
      return;
    }

    if (msg.type === "fatal") {
      setStatus("Error");
      alert(String(msg.message ?? "Unknown error"));
    }
  });

  render();
  setStatus("Idle");
})();
</script>
</body>
</html>`;
}

}

export function activate(context: vscode.ExtensionContext) {
  console.log("CF Local Runner: activate() called");

  const provider = new CfLocalRunnerViewProvider();

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      CfLocalRunnerViewProvider.viewType,
      provider
    )
  );
}

export function deactivate() {}
