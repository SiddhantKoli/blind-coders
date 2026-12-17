/**
 * Airflow DAG reader tests — static scanning of DAG(...) /
 * with DAG / @dag definitions, operator tasks with
 * task_id, @task functions, TaskGroups, >> / << / chain() /
 * set_upstream / set_downstream dependencies, readable
 * schedules (presets expanded, cron named as cron,
 * timedelta summarized, None manual-only), a BashOperator
 * command summarized as its first program and never spoken
 * in full, connection ids named, secret-looking kwargs
 * hidden, malformed files warned about, caps, phrase
 * parsing with negations refused and neighbours (ansible,
 * dbt, list tasks, explain this file, bazel target
 * dependencies) not hijacked, help lengths, and every
 * stated README command total matching package.json.
 * Plain node:test; editor wiring is covered in
 * simulate-e2e.cjs. Airflow and Python are never run.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  bashFirstProgram,
  formatAirflowDagFiles,
  formatAirflowExplain,
  formatAirflowNoFile,
  formatAirflowTaskDependencies,
  formatAirflowTasks,
  formatAirflowTooLarge,
  looksLikeAirflowDag,
  parseAirflow,
} from '../airflowPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

const ETL = [
  'from airflow import DAG',
  'from airflow.operators.bash import BashOperator',
  'from airflow.operators.python import PythonOperator',
  'from datetime import datetime, timedelta',
  '',
  "default_args = {'owner': 'data-team', 'retries': 2,",
  "                'start_date': datetime(2024, 1, 15)}",
  '',
  'with DAG(',
  "    dag_id='etl_daily',",
  "    schedule='@daily',",
  '    catchup=False,',
  '    max_active_runs=1,',
  "    tags=['etl', 'prod'],",
  '    default_args=default_args,',
  ') as dag:',
  '    extract = BashOperator(',
  "        task_id='extract',",
  "        bash_command='python /opt/etl/extract.py --token hunter2secret',",
  '    )',
  '    transform = PythonOperator(',
  "        task_id='transform',",
  '        python_callable=run_transform,',
  "        op_kwargs={'api_key': 'shhvalue'},",
  '    )',
  '    load = BashOperator(',
  "        task_id='load',",
  "        bash_command='psql -h db.internal -c COPY',",
  "        postgres_conn_id='warehouse_pg',",
  "        password='p4ssvalue',",
  '    )',
  '    extract >> transform >> load',
].join('\n');

const TASKFLOW = [
  'from airflow.decorators import dag, task',
  'from datetime import timedelta',
  '',
  "@dag(schedule=timedelta(hours=6), catchup=True, tags=['ml'])",
  'def ml_pipeline():',
  '    @task',
  '    def fetch():',
  '        pass',
  '',
  '    @task',
  '    def train():',
  '        pass',
  '',
  '    fetch() >> train()',
  '',
  'ml_pipeline()',
].join('\n');

test('with DAG: explain speaks id, schedule, dates, counts', () => {
  const info = parseAirflow(ETL);
  assert.equal(info.dags.length, 1);
  assert.equal(info.dags[0]?.dagId, 'etl_daily');
  assert.equal(info.tasks.length, 3);
  const spoken = formatAirflowExplain(ETL, 'en', 'etl.py');
  assert.match(spoken, /Airflow DAG etl_daily, defined with with DAG/);
  assert.match(
    spoken,
    /did not run Airflow or Python or import this file; this is read-only/,
  );
  assert.match(spoken, /scheduled daily, at midnight \(@daily\)/);
  assert.match(spoken, /start date is 2024-01-15/);
  assert.match(spoken, /Catchup is off/);
  assert.match(spoken, /Max active runs is 1/);
  assert.match(spoken, /tags are: etl, prod/);
  assert.match(spoken, /owner is data-team/);
  assert.match(spoken, /default_args keys are: owner, retries, start_date/);
  assert.match(spoken, /It has 3 tasks/);
  assert.doesNotMatch(spoken, /hunter2secret|shhvalue|p4ssvalue/);
});

test('list tasks: order, operator, callable, conn id, secrets hidden', () => {
  const spoken = formatAirflowTasks(ETL, 'en', 'etl.py');
  assert.match(spoken, /There are 3 tasks, in file order: extract \(BashOperator/);
  assert.match(spoken, /transform \(PythonOperator; calls run_transform/);
  assert.match(spoken, /op_kwargs\.api_key value hidden/);
  assert.match(spoken, /load \(BashOperator/);
  assert.match(spoken, /connection warehouse_pg/);
  assert.match(spoken, /password value hidden/);
  // The bash command is summarized, never spoken in full.
  assert.match(spoken, /runs the bash program python/);
  assert.match(spoken, /runs the bash program psql/);
  assert.doesNotMatch(spoken, /extract\.py|hunter2secret|db\.internal|COPY/);
  assert.doesNotMatch(spoken, /shhvalue|p4ssvalue/);
});

test('bash first program: env, sudo and set -e preludes skipped', () => {
  assert.equal(bashFirstProgram('python job.py --flag'), 'python');
  assert.equal(bashFirstProgram('FOO=bar /usr/bin/curl https://x'), 'curl');
  assert.equal(bashFirstProgram('sudo systemctl restart x'), 'systemctl');
  assert.equal(bashFirstProgram('set -e; ./run.sh now'), 'run.sh');
  assert.equal(bashFirstProgram('{{ var.value.cmd }}'), undefined);
});

test('@dag decorator: timedelta schedule, @task tasks, chain', () => {
  const spoken = formatAirflowExplain(TASKFLOW, 'en', 'ml.py');
  assert.match(spoken, /Airflow DAG ml_pipeline, defined with @dag/);
  assert.match(spoken, /scheduled every 6 hours \(a timedelta\)/);
  assert.match(spoken, /Catchup is on/);
  assert.match(spoken, /It has 2 tasks/);
  const tasks = formatAirflowTasks(TASKFLOW, 'en', 'ml.py');
  assert.match(tasks, /fetch \(@task\)/);
  assert.match(tasks, /train \(@task\)/);
  const deps = formatAirflowTaskDependencies(
    TASKFLOW,
    'fetch',
    'en',
    'ml.py',
    'after',
  );
  assert.match(deps, /After fetch runs: train/);
});

test('schedules: cron named as cron, None manual, legacy interval', () => {
  const cron = formatAirflowExplain(
    "dag = DAG('nightly', schedule='30 2 * * 1-5')",
  );
  assert.match(cron, /scheduled the cron schedule "30 2 \* \* 1-5"/);
  const manual = formatAirflowExplain(
    "with DAG(dag_id='manual', schedule=None):\n    pass",
  );
  assert.match(manual, /no schedule; it runs only when triggered manually/);
  const legacy = formatAirflowExplain(
    "dag = DAG(dag_id='old', schedule_interval='@weekly')",
  );
  assert.match(legacy, /weekly, at midnight on Sunday \(@weekly\)/);
  const hourly = formatAirflowExplain(
    "dag = DAG(dag_id='h', schedule='@hourly')",
  );
  assert.match(hourly, /hourly, at the start of every hour/);
});

test('dependencies: >>, <<, chain, set_upstream/downstream, lists', () => {
  const src = [
    "with DAG(dag_id='deps') as dag:",
    "    a = EmptyOperator(task_id='a')",
    "    b = EmptyOperator(task_id='b')",
    "    c = EmptyOperator(task_id='c')",
    "    d = EmptyOperator(task_id='d')",
    "    e = EmptyOperator(task_id='e')",
    '    a >> [b, c]',
    '    d << b',
    '    chain(c, d)',
    '    d.set_downstream(e)',
    '    e.set_upstream(a)',
  ].join('\n');
  const info = parseAirflow(src);
  const pairs = info.edges.map((edge) => `${edge.from}->${edge.to}`);
  for (const expected of ['a->b', 'a->c', 'b->d', 'c->d', 'd->e', 'a->e']) {
    assert.ok(pairs.includes(expected), expected);
  }
  const after = formatAirflowTaskDependencies(src, 'a', 'en', 'deps.py', 'after');
  assert.match(after, /After a runs: b, c, e/);
  const before = formatAirflowTaskDependencies(src, 'd', 'en', 'deps.py', 'before');
  assert.match(before, /Before d runs: b, c/);
  assert.match(before, /After d runs: e/);
});

test('task lookup: unique prefix, ambiguous, not found', () => {
  const src = [
    "with DAG(dag_id='x') as dag:",
    "    e1 = EmptyOperator(task_id='extract_data')",
    "    e2 = EmptyOperator(task_id='extract_meta')",
    "    l = EmptyOperator(task_id='load')",
    '    e1 >> l',
  ].join('\n');
  assert.match(
    formatAirflowTaskDependencies(src, 'load', 'en', 'x.py', 'before'),
    /Before load runs: extract_data/,
  );
  assert.match(
    formatAirflowTaskDependencies(src, 'extract', 'en', 'x.py'),
    /matches more than one task: extract_data, extract_meta/,
  );
  const missing = formatAirflowTaskDependencies(src, 'nope', 'en', 'x.py');
  assert.match(missing, /no task called nope/);
  assert.match(missing, /The tasks are: extract_data/);
  assert.match(
    formatAirflowTaskDependencies(src, undefined, 'en', 'x.py'),
    /Which task/,
  );
});

test('task groups are noted in explain and task list', () => {
  const src = [
    "with DAG(dag_id='grouped') as dag:",
    "    with TaskGroup(group_id='ingest') as ingest:",
    "        pull = EmptyOperator(task_id='pull')",
    "    done = EmptyOperator(task_id='done')",
    '    pull >> done',
  ].join('\n');
  assert.match(formatAirflowExplain(src), /1 task group: ingest/);
  const tasks = formatAirflowTasks(src);
  assert.match(tasks, /pull \(EmptyOperator; in task group ingest\)/);
  assert.match(tasks, /Task groups: ingest/);
});

test('caps: long task and tag lists are counted, not dumped', () => {
  const manyTasks = [
    "with DAG(dag_id='big') as dag:",
    ...Array.from(
      { length: 15 },
      (_, i) => `    t${i} = EmptyOperator(task_id='task${i}')`,
    ),
  ].join('\n');
  const spoken = formatAirflowTasks(manyTasks);
  assert.match(spoken, /There are 15 tasks/);
  assert.match(spoken, /and 3 more/);
  assert.doesNotMatch(spoken, /task14/);
  const manyTags = `dag = DAG(dag_id='t', tags=[${Array.from(
    { length: 11 },
    (_, i) => `'tag${i}'`,
  ).join(', ')}])`;
  const explained = formatAirflowExplain(manyTags);
  assert.match(explained, /and 3 more/);
  assert.doesNotMatch(explained, /tag10/);
});

test('malformed, empty, no-dag, strings and comments are honest', () => {
  const unbalanced = formatAirflowExplain(
    "with DAG(dag_id='broken', schedule='@daily':\n    pass",
  );
  assert.match(unbalanced, /Warning: this file has unbalanced brackets/);
  const unterminated = formatAirflowTasks(
    "x = 'never closed\nwith DAG(dag_id='y') as dag:\n    pass",
  );
  assert.match(unterminated, /unterminated string/);
  assert.match(formatAirflowExplain(''), /file is empty|dag\.py is empty/);
  assert.match(
    formatAirflowExplain('print("hello")\n', 'en', 'script.py'),
    /no DAG definition in script\.py/,
  );
  // A DAG( inside a string or comment defines nothing.
  assert.equal(looksLikeAirflowDag('# DAG(dag_id="x")\n'), false);
  assert.equal(looksLikeAirflowDag('s = "DAG("\n'), false);
  assert.equal(looksLikeAirflowDag('with DAG(dag_id="x"):\n    pass'), true);
  assert.equal(looksLikeAirflowDag('@dag\ndef x():\n    pass'), true);
  assert.match(formatAirflowNoFile('main.py'), /open file main\.py/);
  assert.match(formatAirflowTooLarge('big.py'), /over one megabyte/);
  assert.match(
    formatAirflowDagFiles(['a.py', 'b.py']),
    /2 DAG files in the dags folder: a\.py, b\.py/,
  );
});

test('hindi answers are Devanagari', () => {
  const spoken = formatAirflowExplain(ETL, 'hi', 'etl.py');
  assert.match(spoken, /यह etl\.py है, Airflow DAG etl_daily/);
  assert.match(spoken, /मैंने Airflow या Python नहीं चलाया/);
  assert.match(spoken, /रोज़ आधी रात को/);
  assert.match(spoken, /इसमें 3 tasks हैं/);
  assert.doesNotMatch(spoken, /hunter2secret|p4ssvalue/);
  const tasks = formatAirflowTasks(ETL, 'hi', 'etl.py');
  assert.match(tasks, /3 tasks हैं, file के क्रम में/);
  assert.match(tasks, /bash program python चलाता है/);
  assert.doesNotMatch(tasks, /extract\.py/);
  const deps = formatAirflowTaskDependencies(
    ETL,
    'extract',
    'hi',
    'etl.py',
    'after',
  );
  assert.match(deps, /extract के बाद चलता है: transform/);
  assert.match(formatAirflowNoFile('main.py', 'hi'), /खुली फाइल main\.py/);
});

test('phrases: english intents', () => {
  assert.deepEqual(parseVoiceCommand('explain this dag'), {
    type: 'explainAirflowDag',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this airflow dag'), {
    type: 'explainAirflowDag',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list dag tasks'), {
    type: 'listAirflowDagTasks',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what runs after the extract task'),
    {
      type: 'airflowTaskDependencies',
      task: 'extract',
      direction: 'after',
      language: 'en',
    },
  );
  assert.deepEqual(parseVoiceCommand('what runs before load'), {
    type: 'airflowTaskDependencies',
    task: 'load',
    direction: 'before',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what does the transform task depend on'),
    {
      type: 'airflowTaskDependencies',
      task: 'transform',
      direction: 'before',
      language: 'en',
    },
  );
});

test('phrases: hindi and hinglish ask, hindi answers', () => {
  const cases: [string, object][] = [
    ['dag samjhao', { type: 'explainAirflowDag', language: 'hi' }],
    ['यह airflow dag समझाओ', { type: 'explainAirflowDag', language: 'hi' }],
    ['dag ke tasks batao', { type: 'listAirflowDagTasks', language: 'hi' }],
    ['dag के tasks बताओ', { type: 'listAirflowDagTasks', language: 'hi' }],
    [
      'extract task ke baad kya chalta hai',
      {
        type: 'airflowTaskDependencies',
        task: 'extract',
        direction: 'after',
        language: 'hi',
      },
    ],
    [
      'load task के पहले क्या चलता है',
      {
        type: 'airflowTaskDependencies',
        task: 'load',
        direction: 'before',
        language: 'hi',
      },
    ],
  ];
  for (const [phrase, expected] of cases) {
    assert.deepEqual(parseVoiceCommand(phrase), expected, phrase);
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this dag',
    'never list dag tasks',
    'dag mat samjhao',
    'dag ke tasks mat batao',
    'dag मत समझाओ',
    'do not tell me what runs after the extract task',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.deepEqual(parseVoiceCommand('explain this playbook'), {
    type: 'explainAnsiblePlaybook',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list ansible tasks'), {
    type: 'listAnsibleTasks',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain this dbt project'), {
    type: 'explainDbtProject',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list dbt models'), {
    type: 'listDbtModels',
    language: 'en',
  });
  assert.equal(parseVoiceCommand('list tasks').type, 'listTasks');
  assert.equal(parseVoiceCommand('explain this file').type, 'describeFile');
  assert.equal(
    parseVoiceCommand('what does the app target depend on').type,
    'bazelTargetDeps',
  );
  assert.notEqual(
    parseVoiceCommand('explain this dag with ai').type,
    'explainAirflowDag',
  );
});

test('help: airflow and dag aliases reach packages, caps hold', () => {
  assert.match(formatHelp('airflow'), /list dependencies/);
  assert.match(formatHelp('dag'), /list dependencies/);
  assert.ok(formatHelp('packages').length < 500, 'packages under 500');
  assert.ok(formatHelp().length < 500, 'overview under 500');
});

test('README: every stated command total matches package.json', () => {
  const root = path.join(__dirname, '..', '..');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
  );
  const count = pkg.contributes.commands.length;
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((match) => Number(match[1]));
  assert.ok(stated.length > 10, 'README states the total repeatedly');
  for (const total of stated) {
    assert.equal(total, count, 'every stated total is the real count');
  }
  assert.match(readme, /Airflow DAG reader by voice/);
});
