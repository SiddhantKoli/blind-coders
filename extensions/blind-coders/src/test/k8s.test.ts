/**
 * Kubernetes manifest reader tests — the focused YAML document
 * scanner (multi-document files, flow maps/lists, block
 * scalars, anchors, malformed documents named while others
 * still read), kind-specific extraction, Secret/ConfigMap/env
 * values never reaching the model or any spoken format, spoken
 * formats in English and Hindi, file selection caps, and phrase
 * parsing with negations refused and neighbours (dockerfile,
 * terraform, explain this file, jsonNav keys) not hijacked.
 * Plain node:test; the folder wiring is covered end to end in
 * test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  formatExplainK8s,
  formatK8sContainers,
  formatK8sNoWorkspace,
  formatListK8sResources,
  formatNoK8sFiles,
  isK8sYamlFileName,
  looksLikeK8sManifest,
  parseK8sManifests,
  selectK8sFiles,
} from '../k8sPure';
import type { K8sManifestSet } from '../k8sPure';
import { parseVoiceCommand } from '../parser';

const WEB = [
  'apiVersion: apps/v1',
  'kind: Deployment',
  'metadata:',
  '  name: web',
  '  namespace: prod',
  '  labels: {app: web, tier: frontend}',
  'spec:',
  '  replicas: 3',
  '  selector:',
  '    matchLabels: {app: web}',
  '  template:',
  '    metadata:',
  '      labels: {app: web}',
  '    spec:',
  '      initContainers:',
  '        - name: migrate',
  '          image: web:1.2.3',
  '          command: ["sh", "-c", "run-migrations"]',
  '      containers:',
  '        - name: web',
  '          image: nginx:1.25',
  '          ports:',
  '            - containerPort: 80',
  '              name: http',
  '            - containerPort: 53',
  '              protocol: UDP',
  '          env:',
  '            - name: MODE',
  '              value: env-secret-value',
  '            - name: DB_PASS',
  '              valueFrom: {secretKeyRef: {name: db, key: password}}',
  '          envFrom:',
  '            - configMapRef: {name: settings}',
  '            - secretRef: {name: db-creds}',
  '          resources:',
  '            requests: {cpu: 250m, memory: 128Mi}',
  '            limits:',
  '              cpu: 500m',
  '              memory: 256Mi',
  '---',
  'apiVersion: v1',
  'kind: Service',
  'metadata: {name: web, namespace: prod}',
  'spec:',
  '  type: LoadBalancer',
  '  selector: {app: web, tier: frontend}',
  '  ports:',
  '    - port: 80',
  '      targetPort: 8080',
  '      name: http',
  '    - port: 443',
  '---',
  'apiVersion: networking.k8s.io/v1',
  'kind: Ingress',
  'metadata: {name: web, namespace: prod}',
  'spec:',
  '  rules:',
  '    - host: example.com',
  '      http:',
  '        paths:',
  '          - path: /',
  '            backend: {service: {name: web, port: {number: 80}}}',
  '          - path: /api',
  '    - host: other.example.com',
  '      http:',
  '        paths:',
  '          - path: /v2',
  '',
].join('\n');

const SECRETS = [
  'apiVersion: v1',
  'kind: Secret',
  'metadata: {name: db-creds, namespace: prod}',
  'type: Opaque',
  'data:',
  '  username: dXNlci1zZWNyZXQ=',
  '  password: cGFzc3dvcmQtc2VjcmV0',
  'stringData:',
  '  token: plain-secret-token',
  '---',
  'apiVersion: v1',
  'kind: ConfigMap',
  'metadata: {name: settings}',
  'data:',
  '  config.yaml: |',
  '    key: config-secret-value',
  '    other: thing',
  '  LOG_LEVEL: debug-secret-level',
  '',
].join('\n');

function setOf(text: string, name = 'web.yaml'): K8sManifestSet {
  return parseK8sManifests([{ name, text }]);
}

test('explain: deployment, service and ingress essentials', () => {
  const spoken = formatExplainK8s(setOf(WEB), 'k8s');
  assert.match(spoken, /^Kubernetes manifests in k8s: 1 YAML file read \(web\.yaml\), 3 resources found\./);
  assert.match(spoken, /Deployment web in namespace prod: 3 replicas; containers: migrate \(init container, image web:1\.2\.3\), web \(image nginx:1\.25, ports 80 \(http\), 53 \(UDP\)\)\./);
  assert.match(spoken, /Service web in namespace prod: type LoadBalancer; ports 80 to 8080 \(http\), 443; selector app=web, tier=frontend\./);
  assert.match(spoken, /Ingress web in namespace prod: hosts: example\.com \(paths \/, \/api\); other\.example\.com \(paths \/v2\)\./);
  assert.match(spoken, /Read-only: kubectl was not run and no cluster was contacted\./);
});

test('explain: single open file is named as such', () => {
  const set = parseK8sManifests([{ name: 'web.yaml', text: WEB }], {
    singleFile: true,
  });
  assert.match(
    formatExplainK8s(set, 'k8s'),
    /^The open file web\.yaml is a Kubernetes manifest with 3 resources\. Only the open file was read\./,
  );
});

test('secret and configmap values never reach the model or speech', () => {
  const set = setOf(SECRETS, 'secrets.yaml');
  const model = JSON.stringify(set);
  for (const secret of [
    'dXNlci1zZWNyZXQ=',
    'cGFzc3dvcmQtc2VjcmV0',
    'plain-secret-token',
    'config-secret-value',
    'debug-secret-level',
  ]) {
    assert.ok(!model.includes(secret), `model must not hold ${secret}`);
  }
  const spoken = formatExplainK8s(set, 'k8s');
  assert.match(spoken, /Secret db-creds in namespace prod: type Opaque; 3 keys \(username, password, token\); values are never read out\./);
  assert.match(spoken, /ConfigMap settings: 2 keys \(config\.yaml, LOG_LEVEL\); values are not read out\./);
  assert.doesNotMatch(spoken, /secret-token|config-secret|debug-secret/);
});

test('containers: images, resources, env names only, envFrom sources', () => {
  const set = setOf(WEB);
  assert.ok(!JSON.stringify(set).includes('env-secret-value'));
  const spoken = formatK8sContainers(set, 'k8s');
  assert.match(spoken, /^The manifests in k8s run 2 containers\./);
  assert.match(spoken, /Deployment web in namespace prod: migrate \(image web:1\.2\.3; init container\), web \(image nginx:1\.25; requests cpu 250m, memory 128Mi; limits cpu 500m, memory 256Mi; env names: MODE, DB_PASS \(values are not read out\); env from ConfigMap settings, Secret db-creds\)\./);
  assert.doesNotMatch(spoken, /env-secret-value/);
});

test('containers: none found is said plainly', () => {
  const spoken = formatK8sContainers(setOf(SECRETS), 'k8s');
  assert.match(spoken, /^No containers found in the manifests in k8s\./);
});

test('workloads: statefulset, daemonset, pod, job, cronjob', () => {
  const text = [
    'apiVersion: apps/v1',
    'kind: StatefulSet',
    'metadata: {name: db}',
    'spec:',
    '  replicas: 2',
    '  template: {spec: {containers: [{name: pg, image: postgres:16}]}}',
    '---',
    'apiVersion: apps/v1',
    'kind: DaemonSet',
    'metadata: {name: agent}',
    'spec:',
    '  template:',
    '    spec:',
    '      containers:',
    '      - name: agent',
    '        image: agent:2.0',
    '---',
    'apiVersion: v1',
    'kind: Pod',
    'metadata: {name: debug}',
    'spec:',
    '  containers:',
    '    - name: shell',
    '      image: busybox',
    '---',
    'apiVersion: batch/v1',
    'kind: Job',
    'metadata: {name: migrate}',
    'spec:',
    '  completions: 4',
    '  parallelism: 2',
    '  template: {spec: {containers: [{name: run, image: migrate:1}]}}',
    '---',
    'apiVersion: batch/v1',
    'kind: CronJob',
    'metadata: {name: backup}',
    'spec:',
    '  schedule: "0 2 * * *"',
    '  jobTemplate:',
    '    spec:',
    '      template: {spec: {containers: [{name: dump, image: backup:3}]}}',
    '',
  ].join('\n');
  const spoken = formatExplainK8s(setOf(text), 'k8s');
  assert.match(spoken, /StatefulSet db: 2 replicas; containers: pg \(image postgres:16\)\./);
  assert.match(spoken, /DaemonSet agent: containers: agent \(image agent:2\.0\)\./);
  assert.match(spoken, /Pod debug: containers: shell \(image busybox\)\./);
  assert.match(spoken, /Job migrate: completions 4; parallelism 2; containers: run \(image migrate:1\)\./);
  assert.match(spoken, /CronJob backup: schedule "0 2 \* \* \*"; containers: dump \(image backup:3\)\./);
});

test('pvc, hpa, namespace and defaults', () => {
  const text = [
    'apiVersion: v1',
    'kind: PersistentVolumeClaim',
    'metadata: {name: data}',
    'spec:',
    '  accessModes: [ReadWriteOnce]',
    '  storageClassName: fast',
    '  resources: {requests: {storage: 10Gi}}',
    '---',
    'apiVersion: autoscaling/v2',
    'kind: HorizontalPodAutoscaler',
    'metadata: {name: web}',
    'spec:',
    '  scaleTargetRef: {apiVersion: apps/v1, kind: Deployment, name: web}',
    '  minReplicas: 2',
    '  maxReplicas: 10',
    '---',
    'apiVersion: v1',
    'kind: Namespace',
    'metadata: {name: prod}',
    '---',
    'apiVersion: apps/v1',
    'kind: Deployment',
    'metadata: {name: bare}',
    'spec: {template: {spec: {containers: [{name: app, image: app:1}]}}}',
    '---',
    'apiVersion: v1',
    'kind: Service',
    'metadata: {name: bare}',
    'spec: {ports: [{port: 9000}]}',
    '',
  ].join('\n');
  const spoken = formatExplainK8s(setOf(text), 'k8s');
  assert.match(spoken, /PersistentVolumeClaim data: requests 10Gi of storage; access modes ReadWriteOnce; storage class fast\./);
  assert.match(spoken, /HorizontalPodAutoscaler web: scales Deployment web between 2 and 10 replicas\./);
  assert.match(spoken, /Namespace prod\./);
  assert.match(spoken, /Deployment bare: replicas not set, so 1 by default;/);
  assert.match(spoken, /Service bare: type not set, so ClusterIP by default; ports 9000\./);
});

test('unknown kinds are named with no invented detail', () => {
  const text = [
    'apiVersion: example.com/v1alpha1',
    'kind: Widget',
    'metadata: {name: gadget, namespace: prod}',
    'spec: {size: huge, replicas: 99, image: widget:9}',
    '',
  ].join('\n');
  const spoken = formatExplainK8s(setOf(text), 'k8s');
  assert.match(spoken, /Widget gadget in namespace prod: apiVersion example\.com\/v1alpha1; no detail is read for this kind\./);
  assert.doesNotMatch(spoken, /huge|widget:9|99/);
});

test('malformed and non-manifest documents are named, others read', () => {
  const text = [
    'apiVersion: v1',
    'kind: ConfigMap',
    'metadata: {name: ok}',
    'data: {a: "1"}',
    '---',
    'apiVersion: v1',
    'kind: Secret',
    'metadata: {name: broken}',
    '\tdata: {password: tabbed-secret}',
    '---',
    'name: ci-config',
    'on: [push]',
    'jobs: {build: {runs-on: ubuntu-latest}}',
    '---',
    'apiVersion: v1',
    'kind: Service',
    'metadata: {name: after}',
    'spec: {ports: [{port: 80}]}',
    '',
  ].join('\n');
  const set = setOf(text, 'mixed.yaml');
  assert.equal(set.resources.length, 2);
  assert.equal(set.unreadableDocs.length, 1);
  assert.equal(set.nonManifestDocs, 1);
  const spoken = formatExplainK8s(set, 'k8s');
  assert.match(spoken, /document 2 in mixed\.yaml could not be read/);
  assert.match(spoken, /1 document is not a Kubernetes manifest \(no apiVersion and kind\), skipped\./);
  assert.match(spoken, /Service after:/);
  assert.doesNotMatch(spoken, /tabbed-secret/);
});

test('kind List items count as resources', () => {
  const text = [
    'apiVersion: v1',
    'kind: List',
    'items:',
    '  - apiVersion: v1',
    '    kind: ConfigMap',
    '    metadata: {name: one}',
    '    data: {a: "1"}',
    '  - apiVersion: v1',
    '    kind: Secret',
    '    metadata: {name: two}',
    '    data: {password: list-secret}',
    '',
  ].join('\n');
  const set = setOf(text);
  assert.equal(set.resources.length, 2);
  const spoken = formatListK8sResources(set, 'k8s');
  assert.match(spoken, /^2 Kubernetes resources in k8s: ConfigMap one, Secret two\./);
  assert.doesNotMatch(spoken, /list-secret/);
});

test('yaml shapes: anchors, quoted keys, wrapped flow, comments', () => {
  const text = [
    '# a comment',
    'apiVersion: apps/v1',
    'kind: Deployment',
    'metadata:',
    '  name: anchored',
    '  annotations:',
    '    example.com/note: a long note that',
    '      wraps onto a second line',
    'spec:',
    '  replicas: &replicas 2',
    '  template:',
    '    spec:',
    '      containers:',
    '        - name: app',
    '          image: app:1 # trailing comment',
    '          args: ["--port=8080",',
    '            "--verbose"]',
    '          env:',
    '            - name: QUOTED',
    '              value: "quoted-secret"',
    '',
  ].join('\n');
  const set = setOf(text);
  assert.equal(set.resources.length, 1);
  assert.equal(set.unreadableDocs.length, 0);
  const spoken = formatExplainK8s(set, 'k8s');
  assert.match(spoken, /Deployment anchored: 2 replicas; containers: app \(image app:1\)\./);
  assert.doesNotMatch(JSON.stringify(set), /quoted-secret/);
});

test('caps: explain and list count the rest', () => {
  const docs: string[] = [];
  for (let i = 1; i <= 25; i++) {
    docs.push(
      `apiVersion: v1\nkind: ConfigMap\nmetadata: {name: cm-${i}}\ndata: {a: "1"}`,
    );
  }
  const set = setOf(docs.join('\n---\n'));
  const explained = formatExplainK8s(set, 'k8s');
  assert.match(explained, /ConfigMap cm-10:/);
  assert.doesNotMatch(explained, /ConfigMap cm-11:/);
  assert.match(explained, /And 15 more resources/);
  const listed = formatListK8sResources(set, 'k8s');
  assert.match(listed, /^25 Kubernetes resources in k8s:/);
  assert.match(listed, /and 5 more\./);
});

test('unread files are refused by name with the reason', () => {
  const set = parseK8sManifests([], {
    unreadFiles: [
      { name: 'huge.yaml', reason: 'too-large' },
      { name: 'extra.yaml', reason: 'over-cap' },
    ],
  });
  const spoken = formatExplainK8s(set, 'k8s');
  assert.match(spoken, /^No YAML files could be read in k8s\./);
  assert.match(spoken, /huge\.yaml is over 1 MB and was not read\./);
  assert.match(spoken, /extra\.yaml is beyond the 20-file cap and was not read\./);
});

test('file selection: yaml only, active first, capped at 20', () => {
  assert.ok(isK8sYamlFileName('a.yaml'));
  assert.ok(isK8sYamlFileName('b.YML'));
  assert.ok(!isK8sYamlFileName('c.json'));
  const names = ['z.yaml', 'a.yml', 'notes.md', 'm.yaml'];
  const picked = selectK8sFiles(names, 'm.yaml');
  assert.deepEqual(picked.read, ['m.yaml', 'a.yml', 'z.yaml']);
  assert.deepEqual(picked.overCap, []);
  const many = Array.from({ length: 23 }, (_, i) => `f${i}.yaml`);
  const capped = selectK8sFiles(many);
  assert.equal(capped.read.length, 20);
  assert.equal(capped.overCap.length, 3);
});

test('looksLikeK8sManifest needs apiVersion and kind in one document', () => {
  assert.ok(looksLikeK8sManifest(WEB));
  assert.ok(!looksLikeK8sManifest('name: ci\non: [push]\n'));
  assert.ok(!looksLikeK8sManifest('apiVersion: v1\nmetadata: {name: x}\n'));
  assert.ok(
    !looksLikeK8sManifest('apiVersion: v1\n---\nkind: Service\n'),
  );
});

test('hindi formats answer in Devanagari', () => {
  const set = parseK8sManifests(
    [
      { name: 'web.yaml', text: WEB },
      { name: 'secrets.yaml', text: SECRETS },
    ],
    {},
  );
  const explained = formatExplainK8s(set, 'k8s', 'hi');
  assert.match(explained, /में Kubernetes manifests:/);
  assert.match(explained, /3 replicas; containers:/);
  assert.match(explained, /values कभी नहीं पढ़ी जातीं/);
  assert.match(explained, /kubectl नहीं चलाया गया और किसी cluster से संपर्क नहीं हुआ/);
  assert.doesNotMatch(explained, /plain-secret-token|env-secret-value/);
  const containers = formatK8sContainers(set, 'k8s', 'hi');
  assert.match(containers, /containers चलाते हैं/);
  assert.match(containers, /env के नाम: MODE, DB_PASS \(values नहीं पढ़ी जातीं\)/);
  const listed = formatListK8sResources(set, 'k8s', 'hi');
  assert.match(listed, /Kubernetes resources हैं:/);
  assert.match(formatNoK8sFiles('k8s', 'hi'), /कोई \.yaml या \.yml file नहीं मिली/);
  assert.match(formatK8sNoWorkspace('hi'), /कोई workspace या file खुली नहीं है/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this kubernetes manifest'), {
    type: 'k8sExplain',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what containers does this run'), {
    type: 'k8sContainers',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list kubernetes resources'), {
    type: 'k8sListResources',
    language: 'en',
  });
});

test('phrases: hindi and hinglish answer in hindi', () => {
  for (const phrase of [
    'kubernetes manifest samjhao',
    'यह manifest समझाओ',
    'manifest samjhao',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'k8sExplain',
      language: 'hi',
    });
  }
  assert.deepEqual(parseVoiceCommand('kaun se containers chalte hain'), {
    type: 'k8sContainers',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kubernetes resources batao'), {
    type: 'k8sListResources',
    language: 'hi',
  });
});

test('phrases: negations refused as unknown', () => {
  for (const phrase of [
    'do not explain this kubernetes manifest',
    "don't list kubernetes resources",
    'manifest mat samjhao',
    'kubernetes manifest mat samjhao',
    'manifest मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('phrases: neighbours are not hijacked', () => {
  assert.equal(
    parseVoiceCommand('explain this dockerfile').type,
    'explainDockerfile',
  );
  assert.equal(
    parseVoiceCommand('explain this terraform').type,
    'terraformExplain',
  );
  assert.notEqual(parseVoiceCommand('explain this file').type, 'k8sExplain');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.notEqual(
    parseVoiceCommand('explain this kubernetes manifest with ai').type,
    'k8sExplain',
  );
  assert.notEqual(
    parseVoiceCommand('list resources').type,
    'k8sListResources',
  );
  assert.deepEqual(parseVoiceCommand('help with kubernetes'), {
    type: 'help',
    topic: 'kubernetes',
  });
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  ) as { contributes: { commands: unknown[] } };
  const count = pkg.contributes.commands.length;
  const flat = fs
    .readFileSync(path.join(root, 'README.md'), 'utf8')
    .replace(/\s+/g, ' ');
  const stated = [...flat.matchAll(/(\d+) commands in total/g)].map((m) =>
    Number(m[1]),
  );
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(flat, /Kubernetes manifest reader by voice/);
});
