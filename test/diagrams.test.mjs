import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';

const out = buildSync({ entryPoints: [new URL('../src/diagrams/simple.js', import.meta.url).pathname], bundle: true, format: 'cjs', write: false });
const m = { exports: {} };
new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports);
const { simplify } = m.exports;
const body = (s) => { const r = simplify(s); return r && r.split('\n').slice(1); };

test('arrows without spaces are separated', () => {
  assert.deepEqual(body('graph TD\nA["Ofen (heiß)"]-->B'), ['A[Ofen (heiß)] --> B']);
  assert.deepEqual(body('graph TD\nA-->|ja|B;\nB--nein-->C-1["Text, lang"]:::rot'), ['A -->|ja| B', 'B -- nein --> C-1[Text, lang]:::rot']);
  assert.deepEqual(body('flowchart LR\nA & B-.->C{{x}}==>D((y))'), ['A & B -.-> C{{x}} ==> D((y))']);
});

test('labels that follow after the first use are kept', () => {
  assert.deepEqual(body('flowchart LR\nA --> V\nB --> V{{Markdown Viewer}}\nV:::rot --> B[Ende]'),
    ['A --> V{{Markdown Viewer}}', 'B[Ende] --> V', 'V:::rot --> B']);
});

test('state labels are moved to the front', () => {
  assert.deepEqual(body('stateDiagram-v2\n[*]-->a\na : Offen'), ['state "Offen" as a', '[*] --> a']);
});

test('supported types', () => {
  assert.ok(simplify('sequenceDiagram\nparticipant K as Köchin\nK->>+Ofen: vorheizen\nloop Alle 5 min\nOfen-->>-K: heiß\nend\nNote over K,Ofen: fertig'));
  assert.deepEqual(body('classDiagram\nTier<|--Hund\nTier : +int alter\nclass Hund {\n<<service>>\n+bellen() void\n}'),
    ['Tier <|-- Hund', 'Tier : +int alter', 'class Hund {', '<<service>>', '+bellen() void', '}']);
  assert.ok(simplify('erDiagram\nKUNDE ||--o{ BESTELLUNG : "gibt auf"\nKUNDE {\nstring name PK "Name"\n}'));
});

test('anything unknown goes to Mermaid', () => {
  for (const s of [
    'pie\n"A" : 1', 'mindmap\n  root', 'gantt\ntitle x', '---\ntitle: x\n---\ngraph TD\nA-->B', '%%{init: {}}%%\ngraph TD\nA-->B',
    'graph TD\nA --o B', 'graph TD\nA ----> B', 'graph TD\nA-->B; B-->C', 'graph TD\nclick A "https://x"', 'graph TD\nÜ-->B',
    'graph TD\nA[fa:fa-car x]-->B', 'graph TD\nA@{shape: cloud}', 'graph TD\nsubgraph s\nA\nend\ns-->B', 'graph TD\nstyle A stroke-dasharray: 5',
    'sequenceDiagram\nautonumber\nA->>B: x', 'sequenceDiagram\nactivate A\nA->>B: x', 'sequenceDiagram\nrect rgb(0,0,0)\nA->>B: x\nend',
    'stateDiagram-v2\nstate x <<choice>>\nx-->y', 'classDiagram\nclass A~T~', 'classDiagram\nnote "x"', 'erDiagram\np[Person] {\nstring a\n}',
  ]) assert.equal(simplify(s), null, s);
});
